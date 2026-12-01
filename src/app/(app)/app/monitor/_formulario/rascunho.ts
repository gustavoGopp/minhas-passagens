/**
 * Rascunho do formulário de monitor: o que a pessoa está digitando, com os valores
 * em texto, e a montagem do monitor que vai para o servidor.
 */
import { holidayWindows, PONTE_AEREA } from "@/lib/prices/rule";
import type { MonitorInput } from "@/lib/prices/schema";
import type {
  DateRange,
  Frequency,
  MonitorKind,
  MonitorRule,
  PriceProviderId,
  TimeWindow,
  WeeklySlot,
} from "@/lib/prices/types";
import { parseMoney } from "@/lib/trips/money";

export type Trecho = "outbound" | "return";

export interface Rascunho {
  name: string;
  kind: MonitorKind;
  origin: string;
  destination: string;
  slots: WeeklySlot[];
  ranges: DateRange[];
  leg: Trecho;
  /** Horário de cada um dos dois dias do feriadão. */
  janelas: [TimeWindow, TimeWindow];
  horizon: number;
  target: string;
  marginMode: "brl" | "pct";
  margin: string;
  airlines: string[];
  allowConn: boolean;
  maxDur: string;
  frequency: Frequency;
  provider: PriceProviderId;
  active: boolean;
}

export type Mudar = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => void;

const reais = (cents: number | null | undefined) =>
  cents == null ? "" : (cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, "");
const centavos = (text: string): number | null => {
  const r = parseMoney(text);
  return r.ok ? r.cents : null;
};

export const dataVazia = (): DateRange => ({ start: "", end: "", from: "00:00", to: "23:59" });

/** Os dois horários do feriadão: os da ponte aérea, ou os gravados no monitor. */
function janelasDe(rule: MonitorRule | undefined): { leg: Trecho; janelas: Rascunho["janelas"] } {
  if (rule?.kind !== "holiday") {
    const p = holidayWindows("outbound");
    return { leg: "outbound", janelas: [p.window, p.secondWindow] };
  }
  return { leg: rule.leg, janelas: [rule.window, rule.secondWindow ?? rule.window] };
}

export function rascunhoInicial(initial?: MonitorInput): Rascunho {
  const rule = initial?.rule;
  return {
    name: initial?.name ?? "",
    kind: initial?.kind ?? "weekly",
    origin: initial?.origin ?? "SDU",
    destination: initial?.destination ?? "CGH",
    slots: rule?.kind === "weekly" ? rule.slots : [...PONTE_AEREA.rioSp.rule.slots],
    ranges: rule?.kind === "dates" ? rule.ranges : [dataVazia()],
    ...janelasDe(rule),
    horizon: initial?.horizon_weeks ?? 8,
    target: reais(initial?.target_cents ?? 40000),
    marginMode: initial?.margin_pct != null ? "pct" : "brl",
    margin:
      initial?.margin_pct != null
        ? String(initial.margin_pct)
        : reais(initial?.margin_cents ?? 5000),
    airlines: initial?.airlines ?? ["AD", "G3", "LA"],
    allowConn: initial?.allow_connections ?? false,
    maxDur: initial?.max_duration_min ? String(initial.max_duration_min) : "",
    frequency: initial?.frequency ?? "daily",
    provider: initial?.provider ?? "travelpayouts",
    active: initial?.active ?? true,
  };
}

export function regraDo(r: Rascunho): MonitorRule {
  if (r.kind === "weekly") return { kind: "weekly", slots: r.slots };
  if (r.kind === "dates") return { kind: "dates", ranges: r.ranges };
  return { kind: "holiday", leg: r.leg, window: r.janelas[0], secondWindow: r.janelas[1] };
}

/** O monitor como o servidor recebe; o servidor ainda relê os valores digitados. */
export function monitorDo(r: Rascunho): MonitorInput {
  return {
    name: r.name,
    kind: r.kind,
    origin: r.origin.toUpperCase(),
    destination: r.destination.toUpperCase(),
    rule: regraDo(r),
    horizon_weeks: r.horizon,
    target_cents: centavos(r.target) ?? 0,
    margin_cents: r.marginMode === "brl" ? centavos(r.margin) : null,
    margin_pct: r.marginMode === "pct" && r.margin ? Number(r.margin.replace(",", ".")) : null,
    airlines: r.airlines,
    allow_connections: r.allowConn,
    max_duration_min: r.maxDur ? Number(r.maxDur) : null,
    frequency: r.frequency,
    provider: r.provider,
    active: r.active,
  };
}

/** "Preencher com a ponte aérea": rota, dias e companhias da ponte semanal. */
export function ponteAerea(dir: "rioSp" | "spRio"): Partial<Rascunho> {
  const p = PONTE_AEREA[dir];
  return {
    kind: "weekly",
    origin: p.origin,
    destination: p.destination,
    slots: [...p.rule.slots],
    name: dir === "rioSp" ? "Ponte aérea RJ → SP" : "Ponte aérea SP → RJ",
    allowConn: false,
    airlines: ["AD", "G3", "LA"],
  };
}
