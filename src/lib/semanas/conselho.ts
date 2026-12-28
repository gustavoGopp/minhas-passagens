/**
 * O que fazer com cada trecho que falta: comprar, esperar ou ir de ônibus (13 exemplos
 * aprovados pelo dono em 27/12/2026, em `conselho.test.ts`). Só conta com o preço, o teto e os
 * dias que faltam: não prevê preço, e não sabe o preço nem a vaga do ônibus. Lógica pura.
 */
import { addDays, diffDays } from "@/lib/holidays/dates";
import type { HolidayEvent } from "@/lib/holidays";
import { nearHolidayDates, nearThreshold } from "@/lib/prices/alerts";
import { longWeekends } from "@/lib/prices/rule";
import type { Comparador } from "@/lib/prices/historico";
import { utcToLocal } from "@/lib/trips/time";
import type { Perna, Rotina, Semana } from "./semanas";
import { datasOu, ddmm } from "./textos";
import type { TrechoDaSemana } from "./sem-viagem";
import { enderecoDoTrecho, type Teto } from "./trecho";

/** Com menos dias do que isto até o voo, o app desiste do avião. */
const ESPERA_DIAS = 14;
/** No feriado o ônibus também lota: a espera acaba antes. */
const ESPERA_NO_FERIADO_DIAS = 30;
/** No feriado, preço acima de tantas vezes o teto não vai baixar a tempo. */
const VEZES_O_TETO = 2;

export type Conselho = {
  titulo: string;
  /** O motivo; null quando a tela já diz ("Dentro do teto"). */
  detalhe: string | null;
} & (
  | { tipo: "comprar" | "esperar" }
  /** `garantir`: é feriado, e o ônibus pode lotar. */
  | { tipo: "onibus"; garantir: boolean }
);

type Falta = Extract<Perna, { tipo: "falta" }>;

const quantoFalta = (dias: number) =>
  dias <= 0 ? "É hoje" : dias === 1 ? "Falta 1 dia" : `Faltam ${dias} dias`;

/**
 * O dia sofre com feriado? Os 2 dias em volta dele, como nos preços, e a folga prolongada
 * inteira, da véspera ao dia seguinte: a sexta antes do Carnaval entra.
 */
export const feriadoNoDia =
  (holidays: HolidayEvent[]) =>
  (dia: string): boolean =>
    nearHolidayDates([dia], holidays).size > 0 ||
    longWeekends(holidays, addDays(dia, -1), addDays(dia, 1)).some(
      ({ start, end }) => dia >= addDays(start, -1) && dia <= addDays(end, 1),
    );

export function aconselhar({
  datas,
  preco,
  tetoCents,
  hoje,
  pertoDeFeriado,
  daParaEsperar = false,
  vistoHoje = true,
}: Pick<Falta, "datas" | "preco"> & {
  /** Até quanto a pessoa aceita pagar neste trecho. */
  tetoCents: number;
  hoje: string;
  pertoDeFeriado: (dia: string) => boolean;
  /** O histórico já teve várias datas mais baratas, e há tempo (`opinar`). */
  daParaEsperar?: boolean;
  /** O Google deu este preço hoje, no fuso da pessoa. */
  vistoHoje?: boolean;
}): Conselho {
  if (preco && preco.cents <= tetoCents) {
    if (daParaEsperar)
      return {
        tipo: "esperar",
        titulo: "Espere",
        detalhe: "Cabe no teto, mas costuma aparecer por menos.",
      };
    // "Compre" só com voo visto hoje no Google, dentro do teto (dono, 28/12/2026).
    if (!vistoHoje)
      return {
        tipo: "esperar",
        titulo: "Espere",
        detalhe: "Cabia no teto, mas o preço não é de hoje. O app pergunta de novo de manhã.",
      };
    if (preco.time === null)
      return {
        tipo: "esperar",
        titulo: "Falta ver o voo",
        detalhe:
          "O preço é do Google, de hoje, nos seus horários. O app abre o voo numa das próximas manhãs, ou já, em “Ver o preço agora”.",
      };
    return { tipo: "comprar", titulo: "Compre", detalhe: null };
  }

  const feriado = preco ? pertoDeFeriado(preco.date) : datas.some(pertoDeFeriado);
  const onibus = (detalhe: string): Conselho => ({
    tipo: "onibus",
    garantir: feriado,
    titulo: feriado ? "Vá de ônibus, e garanta logo" : "Vá de ônibus",
    detalhe,
  });
  if (feriado && preco && preco.cents > VEZES_O_TETO * tetoCents)
    return onibus("É feriado e o preço passa do dobro do teto.");

  const dias = diffDays(hoje, datas[0]);
  const espera = feriado ? ESPERA_NO_FERIADO_DIAS : ESPERA_DIAS;
  if (dias < espera) {
    const falta = quantoFalta(dias);
    const quando = feriado ? `É feriado, ${falta[0].toLowerCase()}${falta.slice(1)}` : falta;
    return onibus(
      `${quando} e ${preco ? "o preço não chegou ao teto" : "não vi preço nos seus horários"}.`,
    );
  }
  return {
    tipo: "esperar",
    titulo: `Espere até ${dias === espera ? "hoje" : ddmm(addDays(datas[0], -espera))}`,
    detalhe: feriado
      ? "Depois disso, ônibus: no feriado ele pode lotar."
      : preco
        ? "Se baixar até o teto, eu aviso."
        : "Ainda não vi preço. Se aparecer um até o teto, eu aviso.",
  };
}

/** O conselho de qualquer trecho da pessoa; null se o monitor dele não existe mais. */
export type Conselheiro = (
  qual: "ida" | "volta",
  p: Pick<Falta, "datas" | "preco" | "monitorId">,
) => Conselho | null;

export function conselheiro({
  rotina,
  monitores,
  holidays,
  hoje,
  timeZone,
  comparador,
}: {
  rotina: Rotina | null;
  monitores: (Teto & { id: string })[];
  holidays: HolidayEvent[];
  hoje: string;
  timeZone: string;
  /** Sem ele, o preço que cabe no teto é sempre "Compre". */
  comparador?: Pick<Comparador, "opiniao"> | null;
}): Conselheiro {
  const tetos = new Map(monitores.map((m) => [m.id, nearThreshold(m)]));
  const pertoDeFeriado = feriadoNoDia(holidays);
  return (qual, { datas, preco, monitorId }) => {
    const tetoCents = tetos.get(preco?.monitorId ?? monitorId);
    if (tetoCents === undefined) return null;
    const trecho = rotina?.[qual];
    const opiniao =
      preco && trecho
        ? comparador?.opiniao({
            trecho,
            data: preco.date,
            cents: preco.cents,
            tetoCents,
            confirmado: true,
          })
        : null;
    return aconselhar({
      datas,
      preco,
      tetoCents,
      hoje,
      pertoDeFeriado,
      daParaEsperar: opiniao?.daParaEsperar,
      vistoHoje: preco ? utcToLocal(preco.vistoEm, timeZone).slice(0, 10) === hoje : undefined,
    });
  };
}

export interface LinhaDoOnibus {
  /** "Volta de 05/02: garanta o ônibus". */
  texto: string;
  href: string;
}

/** Os trechos em que o ônibus não pode esperar, para o Início e para o resumo de domingo. */
export const linhasDoOnibus = (
  semanas: Semana[],
  conselhoDe: Conselheiro,
  /** A passagem já está no e-mail, à espera da confirmação? Então o trecho não falta. */
  jaAchei: (t: TrechoDaSemana) => boolean,
): LinhaDoOnibus[] =>
  semanas.flatMap((s) =>
    (["ida", "volta"] as const).flatMap((qual): LinhaDoOnibus[] => {
      const p = s[qual];
      const c = p?.tipo === "falta" ? conselhoDe(qual, p) : null;
      if (p?.tipo !== "falta" || c?.tipo !== "onibus" || !c.garantir) return [];
      if (jaAchei(p.trecho)) return [];
      const quando = p.preco ? ddmm(p.preco.date) : datasOu(p.datas);
      return [
        {
          texto: `${qual === "ida" ? "Ida" : "Volta"} de ${quando}: garanta o ônibus`,
          href: enderecoDoTrecho(qual, p.trecho.dia),
        },
      ];
    }),
  );
