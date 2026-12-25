/** "Liga monitor nos dias de ônibus de janeiro" (exemplo 3): que datas vigiar. Lógica pura. */
import { addDays, weekday } from "@/lib/holidays/dates";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import { mesmasCidades } from "@/lib/prices/resolvidas";
import { nearThreshold } from "@/lib/prices/alerts";
import type { TimeWindow } from "@/lib/prices/types";
import type { Perna, Sentido } from "@/lib/semanas/semanas";
import { datasOu } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { emUso } from "@/lib/trips/sem-uso";
import {
  doCodigo,
  finsDeSemana,
  partidaLocal,
  sentidoDe,
  SITUACAO,
  type Contexto,
  type MonitorDaConversa,
} from "./contexto";
import { combinaComODia, simples, type Dito } from "./datas-da-frase";
import type { Qual } from "./decidir";
import type { ItemDoPlano } from "./plano-tipos";

export interface DiaVigiado extends TimeWindow {
  dia: string;
}

/** O monitor de toda semana deste sentido: dele vêm o alvo, a margem e os horários. */
export function modeloDe(qual: Qual, c: Contexto): MonitorDaConversa | undefined {
  const id = c.rotina?.[qual]?.monitores[0]?.id;
  return c.monitores.find((m) => m.id === id);
}

/** Outro monitor de datas já olha este dia? O de toda semana não conta: é ele que dá o modelo. */
export const jaVigiado = (qual: Qual, dia: string, c: Contexto): MonitorDaConversa | undefined => {
  const sentido = c.rotina?.[qual];
  return c.monitores.find(
    (m) =>
      m.rule.kind === "dates" &&
      sentido &&
      mesmasCidades(m, sentido) &&
      m.rule.ranges.some((r) => r.start <= dia && dia <= r.end),
  );
};

/** Os horários da rotina naquele dia; num dia fora dela, o dia todo. */
function horarios(s: Sentido, dia: string): DiaVigiado[] {
  const doDia = s.slots.filter((x) => x.weekday === weekday(dia));
  const janelas = doDia.length ? doDia : [{ from: "00:00", to: "23:59" }];
  return janelas.map(({ from, to }) => ({ dia, from, to }));
}

function emPalavras({ from, to }: TimeWindow): string {
  if (from === "00:00") return to === "23:59" ? "o dia todo" : `até ${to}`;
  return to === "23:59" ? `a partir de ${from}` : `de ${from} a ${to}`;
}

export interface Fora {
  titulo: string;
  detalhe: string;
}
const maiuscula = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Um trecho vira um item, ou o motivo de não virar. */
function vigiar(
  qual: Qual,
  datas: string[],
  onibus: boolean,
  c: Contexto,
): { item: ItemDoPlano } | { fora: Fora } | null {
  const sentido = c.rotina?.[qual];
  const modelo = modeloDe(qual, c);
  if (!sentido || !modelo) return null;
  const nome = (d: string[]) => `${qual} de ${d.length > 1 ? datasOu(d) : diaEHora(d[0])}`;
  const livres = datas.filter((d) => !jaVigiado(qual, d, c));
  if (!livres.length) return { fora: { titulo: maiuscula(nome(datas)), detalhe: "já vigiada" } };
  const dias = livres.flatMap((d) => horarios(sentido, d));
  const horas = [...new Set(dias.map(emPalavras))].join(" e ");
  return {
    item: {
      titulo: `Vigiar a ${nome(livres)}`,
      detalhe: [
        ...(onibus ? ["Você tem ônibus"] : []),
        maiuscula(horas),
        `Avisa até ${reaisCurtos(nearThreshold(modelo))}`,
      ].join(". "),
      valor: reaisCurtos(modelo.target_cents),
      faz: { tipo: "monitorar", qual, dias, cents: modelo.target_cents },
      dia: livres[0],
    },
  };
}

const diaDa = (f: FlightRow) => partidaLocal(f).slice(0, 10);

/** Os dias de que um pedaço da frase fala ("menos o fim de semana do dia 14"). */
export function diasDe(pedaco: string, dito: Dito, c: Contexto): (dia: string) => boolean {
  if (!pedaco) return () => false;
  const doDia = (dia: string) =>
    (dito.datas.length > 0 || dito.meses.length > 0) && combinaComODia(dito, [dia], [], "algum");
  // O fim de semana em casa: a volta antes dele e a ida depois.
  const fins = /\bfi(m|ns) de semana\b/.test(simples(pedaco))
    ? finsDeSemana(c).filter((x) => doDia(x.sabado) || doDia(x.domingo))
    : [];
  return (dia) =>
    doDia(dia) || fins.some((x) => dia >= addDays(x.sabado, -2) && dia <= addDays(x.domingo, 1));
}

/**
 * Os dias de ônibus quem lista é o app, com o mês e o dia que ela disse: a IA pode esquecer
 * algum. O que falta vem dos códigos dela, conferidos com as datas ditas.
 */
export function datasParaVigiar(
  p: { frase: string; dito: Dito; viagens: string[]; semanas: string[] },
  tirado: (dia: string) => boolean,
  c: Contexto,
): { itens: ItemDoPlano[]; fora: Fora[] } {
  const saida = { itens: [] as ItemDoPlano[], fora: [] as Fora[] };
  const noFimDeSemana = diasDe(p.frase, p.dito, c);
  const daSemana = /(?<!fi[mn]s? de )\bsemana\b/.test(simples(p.frase));
  // "A semana do dia 21" é a ida e a volta dela; "o fim de semana do dia 9", o que fica em volta.
  const serve = (datas: string[], semana: string[] = []) =>
    (combinaComODia(p.dito, daSemana ? [...datas, ...semana] : datas, [], "algum") ||
      datas.some(noFimDeSemana)) &&
    !datas.some(tirado);
  const por = (r: ReturnType<typeof vigiar>) => {
    if (r && "item" in r) saida.itens.push(r.item);
    if (r && "fora" in r) saida.fora.push(r.fora);
  };
  const deOnibus = /\b(onibus|buser|busao)\b/.test(simples(p.frase));
  const futuras = c.viagens.filter((f) => emUso(f) && Date.parse(f.departs_at) > Date.parse(c.now));
  const viagens = deOnibus
    ? futuras.filter((f) => isBus(f.airline))
    : p.viagens.flatMap((v) => doCodigo("v", v, futuras) ?? []);
  for (const f of new Set(viagens)) {
    const qual = sentidoDe(f, c);
    const dia = diaDa(f);
    if (!qual || !serve([dia]) || (p.dito.sentido && p.dito.sentido !== qual)) continue;
    if (isBus(f.airline)) por(vigiar(qual, [dia], true, c));
    else
      saida.fora.push({ titulo: maiuscula(`${qual} de ${diaEHora(dia)}`), detalhe: "já tem voo" });
  }
  if (deOnibus) return saida;
  const perna = (inicio: string, qual: Qual, x: Perna | null) => {
    const semana = Array.from({ length: 7 }, (_, i) => addDays(inicio, i));
    if (x?.tipo === "falta" && serve(x.datas, semana)) return por(vigiar(qual, x.datas, false, c));
    if (x?.tipo === "comprada" && serve([diaDa(x.voo)], semana)) {
      const dia = diaDa(x.voo);
      if (isBus(x.voo.airline)) return por(vigiar(qual, [dia], true, c));
      saida.fora.push({
        titulo: maiuscula(`${qual} de ${diaEHora(dia)}`),
        detalhe: SITUACAO.comprada,
      });
    }
  };
  for (const codigo of new Set(p.semanas)) {
    const [base, so] = codigo.trim().toLowerCase().split(".");
    const s = doCodigo("s", base, c.semanas ?? []);
    if (!s) continue;
    if (so !== "volta") perna(s.inicio, "ida", s.ida);
    if (so !== "ida") perna(s.inicio, "volta", s.volta);
  }
  return saida;
}
