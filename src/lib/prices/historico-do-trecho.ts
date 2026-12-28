/**
 * Do que o app guardou, os preços que valem para dizer se um trecho está barato ou caro: o
 * mesmo sentido, nos horários da pessoa, longe de feriado e confirmados no Google. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import type { HolidayEvent } from "@/lib/holidays";
import { weekday } from "@/lib/holidays/dates";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { nearHolidayDates, nearThreshold } from "./alerts";
import type { PrecoGuardado, TipoDePergunta } from "./opiniao";
import { filtrosDosHorarios } from "./rotina-no-google";
import { inWindows } from "./rule";
import type { MonitorConfig, MonitorKind } from "./types";

export type MonitorDoTrecho = Pick<
  MonitorConfig,
  | "id"
  | "origin"
  | "destination"
  | "rule"
  | "target_cents"
  | "margin_cents"
  | "margin_pct"
  | "allow_connections"
> & { kind: MonitorKind; active: boolean; airlines?: string[] };

export interface VooDoGoogle {
  hora: string;
  centavos: number;
  paradas: number;
}

export interface LinhaDoGoogle {
  origin: string;
  destination: string;
  flight_date: string;
  visto_em: string;
  voos: VooDoGoogle[] | null;
  voos_com_conexao: VooDoGoogle[] | null;
  /** O preço da manhã, já nos horários da rotina. */
  no_horario?: { centavos: number; filtro: string } | null;
}

/** Preço que uma checagem guardou, já confirmado no Google. */
export interface LinhaObservada {
  origin: string | null;
  destination: string | null;
  flight_date: string;
  departs_local: string;
  price_cents: number;
  transfers: number;
  near_holiday: boolean;
  observed_at: string;
}

export interface Trecho {
  origin: string;
  destination: string;
}

export const doTrecho = <T extends { origin: string | null; destination: string | null }>(
  t: Trecho,
  itens: T[],
) => itens.filter((i) => i.origin === t.origin && i.destination === t.destination);

/** O horário cabe em algum monitor ligado? O de feriadão não conta: só trata de feriado. */
export function nosHorarios(monitores: MonitorDoTrecho[], data: string, hora: string): boolean {
  return monitores.some((m) => {
    if (!m.active) return false;
    if (m.rule.kind === "weekly")
      return inWindows(
        hora,
        m.rule.slots.filter((s) => s.weekday === weekday(data)),
      );
    if (m.rule.kind === "dates")
      return inWindows(
        hora,
        m.rule.ranges.filter((r) => r.start <= data && data <= r.end),
      );
    return false;
  });
}

export function precosDoTrecho(
  t: Trecho,
  e: {
    google: LinhaDoGoogle[];
    observadas: LinhaObservada[];
    monitores: MonitorDoTrecho[];
    holidays: HolidayEvent[];
  },
): PrecoGuardado[] {
  const monitores = doTrecho(t, e.monitores);
  const comConexao = monitores.some((m) => m.active && m.allow_connections);
  const google = doTrecho(t, e.google);
  const observadas = doTrecho(t, e.observadas);
  const feriados = nearHolidayDates(
    [...new Set([...google, ...observadas].map((l) => l.flight_date))],
    e.holidays,
  );
  const fuso = airportTimeZone(t.origin) ?? DEFAULT_TZ;
  const filtros = new Set(
    monitores.flatMap((m) =>
      m.active && m.rule.kind === "weekly"
        ? [...filtrosDosHorarios(m.rule.slots, { ...m, airlines: m.airlines ?? [] })]
        : [],
    ),
  );
  // A data em que os voos foram abertos já conta por eles.
  const daManha = google.flatMap((l) =>
    l.no_horario && !l.voos && !l.voos_com_conexao && filtros.has(l.no_horario.filtro)
      ? [{ data: l.flight_date, vistoEm: l.visto_em, cents: l.no_horario.centavos }]
      : [],
  );
  const dosVoos = [
    ...google.flatMap((l) =>
      [...(l.voos ?? []), ...(comConexao ? (l.voos_com_conexao ?? []) : [])].map((v) => ({
        data: l.flight_date,
        vistoEm: l.visto_em,
        hora: v.hora,
        cents: v.centavos,
        paradas: v.paradas,
      })),
    ),
    ...observadas
      .filter((o) => !o.near_holiday)
      .map((o) => ({
        data: o.flight_date,
        vistoEm: utcToLocal(o.observed_at, fuso).slice(0, 10),
        hora: o.departs_local.slice(11, 16),
        cents: o.price_cents,
        paradas: o.transfers,
      })),
  ]
    .filter(
      (p) =>
        (comConexao || p.paradas === 0) &&
        !feriados.has(p.data) &&
        nosHorarios(monitores, p.data, p.hora),
    )
    .map(({ data, vistoEm, cents }) => ({ data, vistoEm, cents }));
  return [...dosVoos, ...daManha.filter((p) => !feriados.has(p.data))];
}

/** Os monitores que dão teto a um trecho: ligados e que não são de feriadão. */
const comTeto = <T extends MonitorDoTrecho>(monitores: T[]) =>
  monitores.filter((m) => m.active && m.kind !== "holiday");

/** O teto do trecho: o maior entre os monitores dele. */
export function tetoDoTrecho<T extends MonitorDoTrecho>(monitores: T[]): number | null {
  const valem = comTeto(monitores);
  return valem.length ? Math.max(...valem.map(nearThreshold)) : null;
}

/** Baixar vale para todo monitor acima do teto novo; subir, só para os que usam o maior teto. */
export function quemMuda<T extends MonitorDoTrecho>(
  monitores: T[],
  pergunta: TipoDePergunta,
  tetoCents: number,
): T[] {
  const maior = tetoDoTrecho(monitores);
  return comTeto(monitores).filter((m) =>
    pergunta === "baixar" ? nearThreshold(m) > tetoCents : nearThreshold(m) === maior,
  );
}

/** O preço-alvo que, com a margem do monitor, põe o teto em `tetoCents`. */
export function alvoParaOTeto(
  m: Pick<MonitorDoTrecho, "margin_cents" | "margin_pct">,
  tetoCents: number,
): number {
  if (m.margin_cents != null) return tetoCents - m.margin_cents;
  if (m.margin_pct != null) return Math.ceil(tetoCents / (1 + m.margin_pct / 100));
  return tetoCents;
}
