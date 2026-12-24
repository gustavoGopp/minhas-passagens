/**
 * "Monitorar todos" os feriadões (pedido do dono, cenário C17): dois monitores do
 * tipo feriado prolongado, ida e volta, pelas próximas 52 semanas. Antes de criar,
 * confere a cota da fonte de preços: nunca gera custo sozinho. Lógica pura.
 */
import type { HolidayEvent } from "@/lib/holidays/types";
import { MAX_TARGET_DATES } from "./hybrid";
import type { MonitorInput } from "./schema";
import {
  expandRule,
  holidayWindows,
  PONTE_AEREA,
  upcomingLongWeekends,
  type LongWeekend,
} from "./rule";
import { estimateQuota, PROVIDER_QUOTA } from "./schedule";
import type { Frequency, MonitorKind, MonitorRule, PriceProviderId } from "./types";

/** O que a conta de cota e a cópia de alvo precisam de cada monitor que já existe. */
export interface MonitorExistente {
  kind: MonitorKind;
  origin: string;
  destination: string;
  rule: MonitorRule;
  horizon_weeks: number;
  target_cents: number;
  margin_cents: number | null;
  margin_pct: number | null;
  airlines: string[];
  allow_connections: boolean;
  max_duration_min: number | null;
  frequency: Frequency;
  provider: PriceProviderId;
  active: boolean;
  long_weekend: string | null;
}

const SEMANAS = 52;

const TRECHOS = [
  { leg: "outbound", name: "Feriadões: ida SP → RJ", rota: PONTE_AEREA.spRio },
  { leg: "return", name: "Feriadões: volta RJ → SP", rota: PONTE_AEREA.rioSp },
] as const;

const DA_FONTE: Record<PriceProviderId, string> = {
  travelpayouts: "do Travelpayouts",
  serpapi: "do SerpApi",
};

/** A sugestão aparece enquanto não há monitor de feriadão (nem pausado) e há feriadão pela frente. */
export function sugerirFeriadoes(input: {
  monitors: Pick<MonitorExistente, "kind">[];
  holidays: HolidayEvent[];
  today: string;
}): boolean {
  if (input.monitors.some((m) => m.kind === "holiday")) return false;
  return upcomingLongWeekends(input.holidays, input.today, SEMANAS).length > 0;
}

/** O monitor cobre este feriadão: é o dele, ou é de todos os feriadões e está ligado. */
export function cobreOFeriadao(
  m: Pick<MonitorExistente, "kind" | "active" | "long_weekend">,
  lw: LongWeekend,
): boolean {
  return m.long_weekend === lw.start || (m.kind === "holiday" && m.active);
}

/** Consultas por mês que os monitores ligados já gastam nesta fonte. */
function usoDaFonte(
  monitors: MonitorExistente[],
  provider: PriceProviderId,
  holidays: HolidayEvent[],
  today: string,
): number {
  return monitors
    .filter((m) => m.active && m.provider === provider)
    .reduce((soma, m) => {
      const n = expandRule(m.rule, { today, horizonWeeks: m.horizon_weeks, holidays }).length;
      return soma + estimateQuota(Math.min(n, MAX_TARGET_DATES), m.frequency, provider).perMonth;
    }, 0);
}

/** Fonte e frequência que não geram custo: a do monitor da ponte aérea, se couber; senão, a grátis. */
function fonteEFrequencia(
  provider: PriceProviderId,
  datas: number,
  uso: number,
): { provider: PriceProviderId; frequency: Frequency; nota: string | null } {
  const q = PROVIDER_QUOTA[provider];
  for (const frequency of ["daily", "weekly"] as const) {
    const total = uso + estimateQuota(datas, frequency, provider).perMonth;
    const cobra = q.usdPerRequest != null && total > (q.freePerMonth ?? 0);
    if (cobra) continue;
    const nota =
      frequency === "weekly"
        ? `Checam toda segunda, para caber nas ${q.freePerMonth} consultas grátis ${DA_FONTE[provider]}.`
        : null;
    return { provider, frequency, nota };
  }
  return {
    provider: "travelpayouts",
    frequency: "daily",
    nota: `Usam a fonte grátis (Travelpayouts), para não gerar custo na sua conta ${DA_FONTE[provider]}.`,
  };
}

/** Os dois monitores de "Monitorar todos", com alvo e companhias da ponte aérea, se houver. */
export function planoDosFeriadoes(input: {
  monitors: MonitorExistente[];
  holidays: HolidayEvent[];
  today: string;
}): { monitores: MonitorInput[]; nota: string | null } {
  const { monitors, holidays, today } = input;
  const modelos = TRECHOS.map((t) =>
    monitors.find(
      (m) =>
        m.kind === "weekly" && m.origin === t.rota.origin && m.destination === t.rota.destination,
    ),
  );
  const regras = TRECHOS.map((t) => ({
    kind: "holiday" as const,
    leg: t.leg,
    ...holidayWindows(t.leg),
  }));
  const datas = regras.reduce(
    (n, rule) => n + expandRule(rule, { today, horizonWeeks: SEMANAS, holidays }).length,
    0,
  );
  const preferida = modelos[0]?.provider ?? modelos[1]?.provider ?? "travelpayouts";
  const fonte = fonteEFrequencia(
    preferida,
    datas,
    usoDaFonte(monitors, preferida, holidays, today),
  );
  const monitores = TRECHOS.map((t, i): MonitorInput => {
    const modelo = modelos[i];
    return {
      name: t.name,
      kind: "holiday",
      origin: t.rota.origin,
      destination: t.rota.destination,
      rule: regras[i],
      horizon_weeks: SEMANAS,
      target_cents: modelo?.target_cents ?? 25000,
      margin_cents: modelo ? modelo.margin_cents : 5000,
      margin_pct: modelo?.margin_pct ?? null,
      airlines: modelo?.airlines ?? ["AD", "G3", "LA"],
      allow_connections: modelo?.allow_connections ?? false,
      max_duration_min: modelo?.max_duration_min ?? null,
      frequency: fonte.frequency,
      provider: fonte.provider,
      active: true,
    };
  });
  return { monitores, nota: fonte.nota };
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "Natal (25 a 27/12)"; nome sem o detalhe entre parênteses ("Carnaval (segunda)"). */
function feriadaoCurto(lw: LongWeekend): string {
  const nome = lw.names[0].replace(/\s*\(.*\)$/, "");
  const inicio =
    lw.start.slice(5, 7) === lw.end.slice(5, 7) ? lw.start.slice(8, 10) : ddmm(lw.start);
  return `${nome} (${inicio} a ${ddmm(lw.end)})`;
}

/** "Próximos: Natal (25 a 27/12) e Confraternização Universal (01 a 03/01)." */
export function proximosFeriadoes(holidays: HolidayEvent[], today: string, n = 2): string {
  const lista = upcomingLongWeekends(holidays, today, SEMANAS).slice(0, n).map(feriadaoCurto);
  if (!lista.length) return "";
  const juntos = lista.length > 1 ? `${lista.slice(0, -1).join(", ")} e ${lista.at(-1)}` : lista[0];
  return `${lista.length > 1 ? "Próximos" : "Próximo"}: ${juntos}.`;
}
