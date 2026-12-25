/**
 * "Compra de mentira": por 4 semanas o app anota o que compraria sozinho, sem comprar
 * nada. Regras aprovadas pelo dono em 24/12/2026 (exemplos em regras.test.ts). Lógica pura.
 */
import { diffDays } from "@/lib/holidays/dates";
import { nearThreshold } from "@/lib/prices/alerts";
import type { MonitorConfig, Offer } from "@/lib/prices/types";

/** Menos que isto é em cima da hora: a decisão é sempre da pessoa. */
const DIAS_MINIMOS = 8;
const PRAZO_CURTO_ATE = 14;
const PRAZO_CHEGANDO_ATE = 21;
const TETO_DO_PRAZO_CURTO = 40_000;
/** Até esta diferença, vale o voo que dá mais tempo em casa. */
const DIFERENCA_PEQUENA = 3_000;

/**
 * O que os monitores podem gastar por dia (2 de calendário, 3 de datas distantes e 2 da
 * viagem próxima): a compra de mentira só usa a sobra.
 */
const BUSCAS_DO_CALENDARIO_POR_DIA = 7;

type Alvo = Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">;

/** Só a ponte entre Santos Dumont e Congonhas, nos dois sentidos. */
export const rotaDaPonte = (r: { origin: string; destination: string }) =>
  (r.origin === "SDU" && r.destination === "CGH") ||
  (r.origin === "CGH" && r.destination === "SDU");

/** Até quanto o app pagaria faltando `dias` para o voo; null: não compraria por preço nenhum. */
export function tetoFaltando(dias: number, monitor: Alvo): number | null {
  if (dias < DIAS_MINIMOS) return null;
  if (dias > PRAZO_CHEGANDO_ATE) return monitor.target_cents;
  const quaseBom = nearThreshold(monitor);
  return dias > PRAZO_CURTO_ATE ? quaseBom : Math.max(TETO_DO_PRAZO_CURTO, quaseBom);
}

/** O preço de uma data do trecho e o monitor que o viu (cada um tem o seu alvo). */
export interface PrecoDaData<M extends Alvo = Alvo> {
  date: string;
  cents: number;
  monitor: M;
}
export type Escolha<M extends Alvo = Alvo> = PrecoDaData<M> & { tetoCents: number };

/**
 * A data que o app compraria para um trecho da semana. Entre as que cabem no teto, a mais
 * barata; até R$ 30 acima dela, ganha a ida mais tarde (segunda) e a volta mais cedo (quinta).
 */
export function escolherNaSemana<M extends Alvo>(input: {
  hoje: string;
  qual: "ida" | "volta";
  /** Os dias do trecho que ainda faltam comprar. */
  datas: string[];
  precos: PrecoDaData<M>[];
}): Escolha<M> | null {
  const { hoje, qual, datas, precos } = input;
  const cabem = precos.flatMap((p): Escolha<M>[] => {
    const tetoCents = tetoFaltando(diffDays(hoje, p.date), p.monitor);
    return datas.includes(p.date) && tetoCents !== null && p.cents <= tetoCents
      ? [{ ...p, tetoCents }]
      : [];
  });
  const menor = Math.min(...cabem.map((c) => c.cents));
  const maisCasa = (a: Escolha<M>, b: Escolha<M>) =>
    qual === "ida" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
  const [escolhida = null] = cabem
    .filter((c) => c.cents - menor <= DIFERENCA_PEQUENA)
    .sort((a, b) => maisCasa(a, b) || a.cents - b.cents);
  return escolhida;
}

/** Conexão, outro aeroporto, outra moeda ou voo sem número: nunca. */
export const foraDoPadrao = (o: Offer) =>
  !rotaDaPonte(o) || o.transfers !== 0 || o.currency !== "BRL" || !o.flightNumber;

/** O voo mais barato da data no preço conferido agora, se ainda couber no teto. */
export function vooParaComprar(ofertas: Offer[], date: string, tetoCents: number): Offer | null {
  const [voo = null] = ofertas
    .filter((o) => o.date === date && !foraDoPadrao(o) && o.priceCents <= tetoCents)
    .sort((a, b) => a.priceCents - b.priceCents || a.time.localeCompare(b.time));
  return voo;
}

/** Buscas que podem sair hoje sem tirar as do calendário de preços até o fim do mês. */
export function sobraDoMes(cabem: number, now: string): number {
  const hoje = now.slice(0, 10);
  const fim = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0));
  const dias = diffDays(hoje, fim.toISOString().slice(0, 10)) + 1;
  return Math.max(0, cabem - dias * BUSCAS_DO_CALENDARIO_POR_DIA);
}

/**
 * Os trechos de um sentido a conferir hoje: todos os que têm voo em até 21 dias (em poucos
 * dias o app já não poderia comprar) e um dos outros, o que espera há mais tempo.
 */
export function aConferirHoje<T extends { date: string; conferidoEm: string | null }>(
  trechos: T[],
  hoje: string,
): T[] {
  const porData = [...trechos].sort((a, b) => a.date.localeCompare(b.date));
  const temPressa = (t: T) => diffDays(hoje, t.date) <= PRAZO_CHEGANDO_ATE;
  const semPressa = porData
    .filter((t) => !temPressa(t))
    .sort((a, b) => (a.conferidoEm ?? "").localeCompare(b.conferidoEm ?? ""));
  return [...porData.filter(temPressa), ...semPressa.slice(0, 1)];
}
