/**
 * Textos do formulário de monitor: dia da semana à vista, resumo de "Mais opções"
 * e quantas datas o monitor vai checar, em palavras e sem jargão. Lógica pura.
 */
import type { HolidayEvent } from "@/lib/holidays/types";
import { airlineName } from "@/lib/trips/airlines";
import { MAX_TARGET_DATES } from "./hybrid";
import { expandRule, WEEKDAYS_PT } from "./rule";
import { estimateQuota, PROVIDER_QUOTA } from "./schedule";
import type { Frequency, MonitorRule, PriceProviderId } from "./types";

/** Os dois dias de cada trecho do feriadão, como rótulo de campo. */
export const NOMES_DOS_DIAS = {
  outbound: ["Véspera", "1º dia"],
  return: ["Último dia", "Dia seguinte"],
} as const;

/** "quinta, 10/12"; vazio para data em branco ou que não existe. */
export function diaComSemana(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return "";
  return `${WEEKDAYS_PT[d.getUTCDay()]}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export const FREQUENCIA: Record<Frequency, string> = {
  daily: "todo dia às 7h",
  twice_daily: "2 vezes por dia (7h e 19h)",
  weekly: "toda segunda às 7h",
};

const FONTE: Record<PriceProviderId, string> = {
  travelpayouts: "fonte grátis",
  serpapi: "SerpApi",
};

/** "Azul, Gol e LATAM" */
export function emLista(nomes: string[]): string {
  return nomes.length < 2 ? nomes.join("") : `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
}

/** Uma linha com o que fica em "Mais opções", para ver sem abrir. */
export function resumoDasOpcoes(o: {
  airlines: string[];
  allow_connections: boolean;
  max_duration_min: number | null;
  frequency: Frequency;
  provider: PriceProviderId;
}): string {
  return [
    o.airlines.length ? emLista(o.airlines.map(airlineName)) : "Todas as companhias",
    o.allow_connections ? "com conexão" : "só direto",
    o.max_duration_min ? `até ${o.max_duration_min} min de voo` : null,
    FREQUENCIA[o.frequency],
    FONTE[o.provider],
  ]
    .filter(Boolean)
    .join(" · ");
}

const NOME_DA_FONTE: Record<PriceProviderId, string> = {
  travelpayouts: "Travelpayouts",
  serpapi: "SerpApi",
};

const dolares = (v: number) => `US$ ${v.toFixed(2).replace(".", ",")}`;

/** Por que o monitor não tem data para checar, conforme o tipo. */
function semDatas(rule: MonitorRule, semanas: number): string {
  if (rule.kind === "weekly" && !rule.slots.length) return "inclua pelo menos um dia da semana";
  if (rule.kind === "holiday") return `não há feriadão nas próximas ${semanas} semanas`;
  if (rule.kind === "weekly") return `nenhum desses dias cai nas próximas ${semanas} semanas`;
  if (rule.ranges.every((r) => !r.start)) return "escolha a data";
  return `as datas já passaram ou ficam depois das próximas ${semanas} semanas`;
}

/**
 * Quantas datas uma checagem vai olhar (no máximo MAX_TARGET_DATES) e quantas consultas isso dá por mês.
 * `problema` pede destaque: nada para checar, ou a fonte vai cobrar.
 */
export function datasParaChecar(input: {
  rule: MonitorRule;
  horizonWeeks: number;
  frequency: Frequency;
  provider: PriceProviderId;
  today: string;
  holidays?: HolidayEvent[];
}): { n: number; texto: string; problema: boolean } {
  const total = expandRule(input.rule, {
    today: input.today,
    horizonWeeks: input.horizonWeeks,
    holidays: input.holidays,
  }).length;
  const n = Math.min(total, MAX_TARGET_DATES);
  if (!n) {
    return {
      n,
      problema: true,
      texto: `Nenhuma data para checar: ${semDatas(input.rule, input.horizonWeeks)}.`,
    };
  }
  const q = estimateQuota(n, input.frequency, input.provider);
  const corte = total > n ? ` (as mais próximas, de ${total})` : "";
  const conta = `${n} ${n === 1 ? "data" : "datas"} para checar${corte}, cerca de ${q.perMonth.toLocaleString("pt-BR")} consultas por mês.`;
  const gratis = PROVIDER_QUOTA[input.provider].freePerMonth;
  const nome = NOME_DA_FONTE[input.provider];
  if (q.usdPerMonth) {
    const custo = `cerca de ${dolares(q.usdPerMonth)} por mês na sua conta`;
    return {
      n,
      problema: true,
      texto: `${conta} Passa das ${gratis} grátis do ${nome}: ${custo}.`,
    };
  }
  return { n, problema: false, texto: `${conta} Grátis.` };
}
