/**
 * "Compras da semana": até três passagens que faltam na rotina e estão dentro do teto do
 * monitor, o que sobra das próximas 4 semanas e, sem nada bom, o preço mais perto do teto
 * (15 exemplos aprovados pelo dono em 25/12/2026, em `compras.test.ts`). O app só mostra:
 * não compra e não diz se o preço vai subir ou cair. Lógica pura.
 */
import { addDays, weekday } from "@/lib/holidays/dates";
import { nearThreshold } from "@/lib/prices/alerts";
import { diaEHora } from "@/lib/prices/detalhe";
import { normalizeAirline } from "@/lib/prices/filter";
import { reaisCurtos } from "@/lib/prices/lista";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import type { MonitorConfig } from "@/lib/prices/types";
import { airlineName } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";
import {
  PRECO_VALE_MS,
  proximasSemanas,
  SEMANAS_A_FRENTE,
  type MonitorDaRotina,
  type Perna,
  type PrecoVisto,
  type Semana,
} from "./semanas";
import { escolherODia } from "./tempo-em-casa";
import { datasOu, precoEmPalavras, quandoFoiVisto } from "./textos";

/** Até onde os monitores olham: 5 meses. */
export const DIAS_A_FRENTE = 150;
/** Cobre os 150 dias, com a semana que já começou. */
const SEMANAS = 23;
const MAXIMO = 3;
/** As checagens saem às 7h, espalhadas por até 24 minutos: a de ontem cedo já não conta. */
const CHECAGEM_VALE_MS = 25 * 3_600_000;

type Qual = "ida" | "volta";

export interface MonitorComTeto
  extends
    MonitorDaRotina,
    Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct" | "frequency"> {
  last_checked_at: string | null;
  last_error: string | null;
}

export interface Sugestao {
  qual: Qual;
  preco: PrecoVisto;
  tetoCents: number;
  /** "Na sexta às 10:00 custa R$ 18 a menos e dá 15 horas a menos em casa." */
  outroDia: string | null;
}

export interface ComprasDaSemana {
  /**
   * `nada`: as buscas deram certo e nenhum preço está no teto. `nao-vi`: alguma busca não
   * deu certo, então o app não sabe. `completo`: nenhum trecho falta.
   */
  tipo: "compras" | "nada" | "nao-vi" | "completo";
  sugestoes: Sugestao[];
  /** Quantas outras também estão dentro do teto. */
  aMais: number;
  /** Só em `nada`. */
  maisPerto: { qual: Qual; preco: PrecoVisto; acimaCents: number } | null;
  /** O que falta nas próximas 4 semanas e não foi citado acima. */
  faltam: { qual: Qual; datas: string[]; preco: PrecoVisto | null; monitorId: string }[];
  /** Os sentidos em que falta trecho e a busca de hoje não deu certo. */
  naoVi: Qual[];
  /** O teto, se é o mesmo em todos os monitores da rotina. */
  tetoCents: number | null;
}

/** As próximas 4; a semana que já acabou, com a volta marcada para hoje, não ocupa vaga. */
export const semanasPerto = (semanas: Semana[], hoje: string) =>
  semanas.slice(0, SEMANAS_A_FRENTE + (semanas[0]?.fim < hoje ? 1 : 0));

type ComHora = PrecoVisto & { time: string };
const comHora = (p: PrecoVisto): p is ComHora => p.time !== null;
const partida = (p: ComHora) => Date.parse(`${p.date}T${p.time}:00Z`);

/** O outro dia do trecho, quando trocar preço por horas em casa é uma escolha de verdade. */
function outroDia(escolhida: PrecoVisto, cabem: PrecoVisto[], qual: Qual): string | null {
  if (!comHora(escolhida)) return null;
  const [outra] = cabem
    .filter(comHora)
    .filter((p) => p.date !== escolhida.date)
    .map((p) => {
      const depois = Math.round((partida(p) - partida(escolhida)) / 3_600_000);
      return { p, reais: p.cents - escolhida.cents, horas: qual === "ida" ? depois : -depois };
    })
    .filter((o) => o.reais * o.horas > 0)
    .sort((a, b) => a.p.cents - b.p.cents);
  if (!outra) return null;
  const { p, reais, horas } = outra;
  const dia = weekday(p.date);
  const sinal = reais > 0 ? "a mais" : "a menos";
  const h = Math.abs(horas);
  return `${dia === 0 || dia === 6 ? "No" : "Na"} ${WEEKDAYS_PT[dia]} às ${p.time} custa ${reaisCurtos(Math.abs(reais))} ${sinal} e dá ${h} ${h === 1 ? "hora" : "horas"} ${sinal} em casa.`;
}

export function comprasDaSemana(
  input: Omit<Parameters<typeof proximasSemanas>[0], "quantas"> & { monitores: MonitorComTeto[] },
): ComprasDaSemana {
  const { rotina, monitores, now } = input;
  const hoje = utcToLocal(now, input.timeZone).slice(0, 10);
  const ultimo = addDays(hoje, DIAS_A_FRENTE);
  const doId = new Map(monitores.map((m) => [m.id, m]));
  const idade = (iso: string) => Date.parse(now) - Date.parse(iso);

  const semanas = proximasSemanas({ ...input, quantas: SEMANAS });
  const perto = new Set(semanasPerto(semanas, hoje));
  const trechos = semanas.flatMap((s) =>
    (["ida", "volta"] as const).flatMap((qual) => {
      const p: Perna | null = s[qual];
      if (p?.tipo !== "falta") return [];
      const ids = new Set(rotina[qual]?.monitores.map((m) => m.id));
      const datas = p.datas.filter((d) => d > hoje && d <= ultimo);
      const precos = input.precos.flatMap((x) => {
        const m = ids.has(x.monitorId) ? doId.get(x.monitorId) : undefined;
        return m && datas.includes(x.date) && idade(x.vistoEm) <= PRECO_VALE_MS
          ? [{ ...x, tetoCents: nearThreshold(m) }]
          : [];
      });
      const cabem = precos.filter((x) => x.cents <= x.tetoCents);
      const escolhida = escolherODia(cabem, qual);
      const sugestao: Sugestao | null = escolhida && {
        qual,
        preco: escolhida,
        tetoCents: escolhida.tetoCents,
        outroDia: outroDia(escolhida, cabem, qual),
      };
      return [{ qual, perna: p, perto: perto.has(s), olhado: datas.length > 0, precos, sugestao }];
    }),
  );

  const noTeto = trechos
    .flatMap((t) => (t.sugestao ? [{ t, s: t.sugestao }] : []))
    .sort((a, b) => {
      if (a.t.perto !== b.t.perto) return a.t.perto ? -1 : 1;
      const porData = a.s.preco.date.localeCompare(b.s.preco.date);
      return a.t.perto ? porData : a.s.preco.cents - b.s.preco.cents || porData;
    });
  const mostradas = noTeto.slice(0, MAXIMO);

  const deHoje = (m: MonitorComTeto) =>
    m.last_checked_at !== null && idade(m.last_checked_at) <= CHECAGEM_VALE_MS;
  // Um monitor que falhou pode ser o que tinha o preço bom: nenhum pode ter falhado. O que
  // só checa às segundas não tem checagem no domingo, e isso não é falha.
  const viu = (qual: Qual) => {
    const doSentido = (rotina[qual]?.monitores ?? []).flatMap(({ id }) => doId.get(id) ?? []);
    return (
      doSentido.some(deHoje) &&
      doSentido.every(
        (m) => !m.last_error && (deHoje(m) || (m.frequency === "weekly" && m.last_checked_at)),
      )
    );
  };
  const naoVi = (["ida", "volta"] as const).filter(
    (qual) => trechos.some((t) => t.qual === qual && t.olhado) && !viu(qual),
  );
  const tipo = mostradas.length
    ? "compras"
    : !trechos.length
      ? "completo"
      : naoVi.length
        ? "nao-vi"
        : "nada";

  const [maisPerto = null] =
    tipo === "nada"
      ? trechos
          .flatMap((t) => t.precos.map((x) => ({ t, x, acimaCents: x.cents - x.tetoCents })))
          .sort((a, b) => a.acimaCents - b.acimaCents || a.x.date.localeCompare(b.x.date))
      : [];
  const citados = new Set([...mostradas.map((m) => m.t), ...(maisPerto ? [maisPerto.t] : [])]);

  const tetos = new Set(
    [rotina.ida, rotina.volta]
      .flatMap((s) => s?.monitores ?? [])
      .flatMap(({ id }) => doId.get(id) ?? [])
      .map(nearThreshold),
  );
  return {
    tipo,
    sugestoes: mostradas.map((m) => m.s),
    aMais: noTeto.length - mostradas.length,
    maisPerto: maisPerto && {
      qual: maisPerto.t.qual,
      preco: maisPerto.x,
      acimaCents: maisPerto.acimaCents,
    },
    faltam: trechos
      .filter((t) => t.perto && !citados.has(t))
      .map(({ qual, perna }) => ({
        qual,
        datas: perna.datas,
        preco: perna.preco,
        monitorId: perna.monitorId,
      })),
    naoVi,
    tetoCents: tetos.size === 1 ? [...tetos][0] : null,
  };
}

export const companhiaDo = (p: PrecoVisto) =>
  p.airline ? airlineName(normalizeAirline(p.airline)) : null;

const NOME = { ida: "Ida", volta: "Volta" } as const;

/** "Hoje não consegui ver os preços da volta."; null se todas as buscas deram certo. */
export function naoConseguiVer({ naoVi }: Pick<ComprasDaSemana, "naoVi">): string | null {
  if (!naoVi.length) return null;
  return `Hoje não consegui ver os preços${naoVi.length === 1 ? ` da ${naoVi[0]}` : ""}.`;
}

/** "Mais 2 dentro do teto"; null se não há mais nenhuma. */
export const maisNoTeto = ({ aMais }: Pick<ComprasDaSemana, "aMais">) =>
  aMais ? `Mais ${aMais} dentro do teto` : null;

/** O bloco do resumo de domingo, no lugar de "Falta comprar"; vazio se nada falta. */
export function linhasDoResumo(c: ComprasDaSemana, now: string, timeZone: string): string[] {
  if (c.tipo === "completo") return [];
  const doPreco = (p: PrecoVisto) => precoEmPalavras(p, now, timeZone);
  const perto = c.maisPerto;
  const mais = maisNoTeto(c);
  return [
    "Compras da semana",
    ...c.sugestoes.map(({ qual, preco, outroDia: outro }) => {
      const linha = [doPreco(preco), companhiaDo(preco)].filter(Boolean).join(", ");
      return [`${NOME[qual]}: ${linha}.`, outro].filter(Boolean).join(" ");
    }),
    ...(mais ? [`${mais}.`] : []),
    ...(c.tipo === "nada" ? ["Hoje, nada para comprar."] : []),
    ...(perto
      ? [
          `O mais perto do teto: ${[
            `${perto.qual} ${diaEHora(perto.preco.date, perto.preco.time ?? undefined)}`,
            reaisCurtos(perto.preco.cents),
            quandoFoiVisto(perto.preco.vistoEm, now, timeZone),
            `${reaisCurtos(perto.acimaCents)} acima`,
          ]
            .filter(Boolean)
            .join(", ")}.`,
        ]
      : []),
    ...[naoConseguiVer(c)].filter((l) => l !== null),
    ...(c.faltam.length
      ? [
          "Ainda faltam",
          ...c.faltam.map(
            (f) =>
              `${NOME[f.qual]} de ${datasOu(f.datas)}: ${f.preco ? doPreco(f.preco) : "sem preço ainda"}.`,
          ),
        ]
      : []),
  ];
}

/** A linha do Início sai no domingo e na segunda. */
export function diaDaLinhaNoInicio(now: string, timeZone: string): boolean {
  return weekday(utcToLocal(now, timeZone).slice(0, 10)) <= 1;
}

/** "Compras da semana: 3 dentro do teto"; null se nada falta. */
export function linhaDoInicio(c: ComprasDaSemana): string | null {
  if (c.tipo === "completo") return null;
  const n = c.sugestoes.length + c.aMais;
  const como = {
    compras: `${n} dentro do teto`,
    nada: "hoje, nada",
    "nao-vi": "não consegui ver os preços",
  }[c.tipo];
  return `Compras da semana: ${como}`;
}
