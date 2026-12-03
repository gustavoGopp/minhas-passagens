import { addDays } from "@/lib/holidays/dates";
import type { Target } from "./types";

// Piloto do calendário (só medição): contas puras, sem banco nem rede.

/** O calendário olha de hoje+60 a hoje+150 dias. */
export const CAL_DE_DIAS = 60;
export const CAL_ATE_DIAS = 150;
/** Teto próprio do piloto: buscas de calendário por pessoa por dia. */
export const CAL_TETO_POR_DIA = 8;
/** Faltando mais do que isto numa ponta do intervalo, a resposta conta como cortada. */
const FOLGA_DE_CORTE_DIAS = 7;

export interface Intervalo {
  inicio: string;
  fim: string;
}

/** O intervalo do dia, numa busca ou em dois pedaços seguidos (sem buraco, sem repetir). */
export function intervalosDoCalendario(today: string, pedacos: 1 | 2): Intervalo[] {
  const inicio = addDays(today, CAL_DE_DIAS);
  const fim = addDays(today, CAL_ATE_DIAS);
  if (pedacos === 1) return [{ inicio, fim }];
  const meio = addDays(inicio, Math.ceil((CAL_ATE_DIAS - CAL_DE_DIAS + 1) / 2) - 1);
  return [
    { inicio, fim: meio },
    { inicio: addDays(meio, 1), fim },
  ];
}

/** O que se guarda de cada busca da rodada anterior. */
export interface RodadaAnterior {
  requests: number;
  error: string | null;
  range_start: string;
  range_end: string;
  first_date: string | null;
  last_date: string | null;
}

/**
 * Quantas buscas a rodada de hoje faz. Começa com uma. Se a última rodada com busca
 * veio com erro, vazia ou cortada, passa a dividir o intervalo em duas; e continua em
 * duas depois disso. Linhas de rodada pulada (sem busca) não decidem nada.
 */
export function pedacosDaRodada(anterior: RodadaAnterior[]): 1 | 2 {
  const feitas = anterior.filter((r) => r.requests > 0);
  if (!feitas.length) return 1;
  if (feitas.length > 1) return 2;
  const r = feitas[0];
  if (r.error || !r.first_date || !r.last_date) return 2;
  const cortada =
    r.first_date > addDays(r.range_start, FOLGA_DE_CORTE_DIAS) ||
    r.last_date < addDays(r.range_end, -FOLGA_DE_CORTE_DIAS);
  return cortada ? 2 : 1;
}

/**
 * Filtro de horário (`outbound_times`: hora inicial e última hora de partida) quando
 * todos os dias têm a mesma janela única, em horas cheias. "06:00–10:00" vira "6,9";
 * "23:59" vale como fim do dia. Em qualquer outro caso, null: a busca vai sem filtro.
 */
export function horariosDaJanela(targets: Target[]): string | null {
  const janelas = new Set(
    targets.map((t) => (t.windows.length === 1 ? `${t.windows[0].from}-${t.windows[0].to}` : "")),
  );
  if (janelas.size !== 1) return null;
  const [de, ate] = [...janelas][0].split("-");
  const inicio = /^(\d{2}):00$/.exec(de ?? "");
  const fim = ate === "23:59" ? ["", "24"] : /^(\d{2}):00$/.exec(ate ?? "");
  if (!inicio || !fim) return null;
  const [a, b] = [Number(inicio[1]), Number(fim[1]) - 1];
  return a <= b ? `${a},${b}` : null;
}

export interface Comparacao {
  interest_dates: number;
  interest_priced: number;
  /** Dias de interesse com preço nas duas fontes. */
  interest_tp: number;
  cheaper: number;
  equal_price: number;
  pricier: number;
  /** Mediana de (calendário − outra fonte), em centavos; null sem dia em comum. */
  median_diff_cents: number | null;
}

/** Compara o calendário com a outra fonte, só nos dias de interesse do monitor. */
export function compararComOutraFonte(
  precos: { date: string; priceCents: number }[],
  interesse: string[],
  outra: Map<string, number>,
): Comparacao {
  const doCalendario = new Map(precos.map((p) => [p.date, p.priceCents]));
  const comPreco = interesse.filter((d) => doCalendario.has(d));
  const diferencas = comPreco
    .filter((d) => outra.has(d))
    .map((d) => (doCalendario.get(d) ?? 0) - (outra.get(d) ?? 0))
    .sort((a, b) => a - b);
  const n = diferencas.length;
  const mediana = !n
    ? null
    : n % 2
      ? diferencas[(n - 1) / 2]
      : Math.round((diferencas[n / 2 - 1] + diferencas[n / 2]) / 2);
  return {
    interest_dates: interesse.length,
    interest_priced: comPreco.length,
    interest_tp: n,
    cheaper: diferencas.filter((d) => d < 0).length,
    equal_price: diferencas.filter((d) => d === 0).length,
    pricier: diferencas.filter((d) => d > 0).length,
    median_diff_cents: mediana,
  };
}
