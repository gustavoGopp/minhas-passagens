import { addDays } from "./dates";
import {
  brazilCityHolidays,
  brazilNationalHolidays,
  brazilStateHolidays,
  christianObservances,
  listCities,
  listStates,
} from "./brazil";
import { jewishHolidays } from "./hebrew";
import type { HolidayEvent, HolidayKind, Lugar } from "./types";

export type { HolidayEvent, HolidayKind, HolidaySource, Lugar } from "./types";
export { nomeDoFeriado } from "./nome";
export { listCities, listStates, REGIONAL_SOURCE } from "./brazil";

export interface HolidayPreferences {
  uf?: string | null;
  /** Código "UF-CIDADE" da semente (ex.: "SP-SP"). */
  city?: string | null;
  /** Mostrar pontos facultativos (Carnaval, Corpus Christi...). */
  showOptional?: boolean;
  showChristian?: boolean;
  showJewish?: boolean;
  /** Calendário judaico de Israel (padrão: diáspora). */
  jewishIsrael?: boolean;
  /** Outras cidades da rotina, além da do perfil (`lugaresDaRotina`). */
  tambem?: Lugar[];
}

export interface HolidayOverride {
  /** "add" cria um feriado próprio; "hide" esconde um evento pela chave. */
  action: "add" | "hide";
  date: string;
  /** Para "hide": chave do evento a esconder. Para "add": opcional. */
  key?: string | null;
  name?: string | null;
  kind?: HolidayKind | null;
}

const KIND_RANK: Record<HolidayKind, number> = { holiday: 3, optional: 2, observance: 1 };

/**
 * Feriados do ano conforme as preferências do usuário, já mesclados:
 * se o mesmo dia tem o mesmo nome em mais de uma fonte (ex.: Corpus Christi
 * nacional facultativo e municipal em São Paulo), fica a versão mais forte.
 */
export function getHolidays(
  year: number,
  prefs: HolidayPreferences = {},
  overrides: HolidayOverride[] = [],
): HolidayEvent[] {
  let events: HolidayEvent[] = [...brazilNationalHolidays(year)];
  if (prefs.uf) events.push(...brazilStateHolidays(year, prefs.uf));
  if (prefs.city) events.push(...brazilCityHolidays(year, prefs.city));
  if (prefs.showChristian) events.push(...christianObservances(year));
  if (prefs.showJewish) events.push(...jewishHolidays(year, { israel: prefs.jewishIsrael }));

  // Mescla duplicatas (mesmo dia e mesmo nome normalizado), mantendo o tipo mais forte.
  const byKey = new Map<string, HolidayEvent>();
  for (const e of events) {
    const k = `${e.date}|${normalizeName(e.name)}`;
    const prev = byKey.get(k);
    const maisForte = !prev || KIND_RANK[e.kind] > KIND_RANK[prev.kind] ? e : prev;
    // O facultativo nacional que a pessoa não quer ver não torna nacional o feriado do estado.
    const nacional = [e, prev].some(
      (x) =>
        x?.nacional ||
        (x?.source === "br_national" && (x.kind === "holiday" || prefs.showOptional !== false)),
    );
    byKey.set(k, nacional ? { ...maisForte, nacional } : maisForte);
  }
  events = [...byKey.values()];

  if (prefs.showOptional === false) events = events.filter((e) => e.kind !== "optional");
  if (prefs.tambem?.length) events = comOutrosLugares(events, year, prefs);

  for (const o of overrides) {
    if (!o.date.startsWith(`${year}-`)) continue;
    if (o.action === "hide") {
      events = events.filter((e) => !(e.date === o.date && (!o.key || e.key === o.key)));
    } else if (o.name) {
      events.push({
        key: o.key ?? `custom:${o.date}:${normalizeName(o.name)}`,
        name: o.name,
        date: o.date,
        endDate: o.date,
        kind: o.kind ?? "holiday",
        source: "custom",
        region: "CUSTOM",
        startsAtSunset: false,
      });
    }
  }

  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || KIND_RANK[b.kind] - KIND_RANK[a.kind],
  );
}

/**
 * Soma os feriados dos outros lugares da rotina e diz onde vale cada feriado que não é
 * nacional. O que já estava na lista fica como está: quem o escondeu continua sem vê-lo.
 */
function comOutrosLugares(
  events: HolidayEvent[],
  year: number,
  prefs: HolidayPreferences,
): HolidayEvent[] {
  const chave = (e: HolidayEvent) => `${e.date}|${normalizeName(e.name)}`;
  const todos = new Map(events.map((e) => [chave(e), e]));
  for (const l of prefs.tambem ?? []) {
    const doLugar = [
      ...brazilStateHolidays(year, l.uf),
      ...(l.city ? brazilCityHolidays(year, l.city) : []),
    ];
    for (const e of doLugar) {
      if (e.kind === "optional" && prefs.showOptional === false) continue;
      if (!todos.has(chave(e))) todos.set(chave(e), e);
    }
  }
  return [...todos.values()].map((e) => {
    const onde = e.nacional ? undefined : nomeDaRegiao(e);
    return onde ? { ...e, onde } : e;
  });
}

/** "BR-RJ" e "BR-RJ-RJ" → "Rio de Janeiro"; feriado que não é de estado nem de cidade, undefined. */
function nomeDaRegiao(e: HolidayEvent): string | undefined {
  const codigo = e.region.replace("BR-", "");
  if (e.source === "br_state") return listStates().find((s) => s.uf === codigo)?.name;
  if (e.source === "br_city") return listCities().find((c) => c.code === codigo)?.name;
  return undefined;
}

/** O feriado (ou facultativo) é folga neste lugar? O que a pessoa cadastrou vale em todos. */
export function folgaEm(e: HolidayEvent, l: Lugar): boolean {
  if (e.kind === "observance") return false;
  return (
    e.nacional === true ||
    e.source === "custom" ||
    e.region === `BR-${l.uf}` ||
    (l.city !== null && e.region === `BR-${l.city}`)
  );
}

/** Eventos que tocam o intervalo [from, to] (datas ISO inclusivas), útil para viagens e monitores. */
export function holidaysBetween(events: HolidayEvent[], from: string, to: string): HolidayEvent[] {
  return events.filter((e) => e.endDate >= from && e.date <= to);
}

/**
 * Feriados a até `days` dias de uma data (antes ou depois), considerando a véspera
 * para eventos que começam ao pôr do sol.
 */
export function holidaysNear(events: HolidayEvent[], date: string, days: number): HolidayEvent[] {
  return holidaysBetween(events, addDays(date, -days), addDays(date, days)).filter(
    (e) => e.kind !== "observance" || e.startsAtSunset,
  );
}

function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*\(.*\)\s*/g, "")
    .trim();
}

/** Linhas de `holiday_overrides` (banco) → ajustes aceitos por getHolidays(). */
export function overridesFromRows(
  rows: {
    action: string;
    date: string;
    event_key?: string | null;
    name?: string | null;
    kind?: string | null;
  }[],
): HolidayOverride[] {
  return rows.map((o) => ({
    action: o.action === "hide" ? "hide" : "add",
    date: o.date,
    key: o.event_key ?? null,
    name: o.name ?? null,
    kind: (o.kind as HolidayKind | null) ?? null,
  }));
}

/** Feriados de `today` até o fim do ano seguinte (cobre monitores de até 52 semanas). */
export function holidaysAround(
  today: string,
  prefs: HolidayPreferences = {},
  overrides: HolidayOverride[] = [],
): HolidayEvent[] {
  const year = Number(today.slice(0, 4));
  return [...getHolidays(year, prefs, overrides), ...getHolidays(year + 1, prefs, overrides)];
}
