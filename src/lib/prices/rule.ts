import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { nomeDoFeriado } from "@/lib/holidays/nome";
import type { HolidayEvent } from "@/lib/holidays/types";
import type { MonitorRule, Target, TimeWindow } from "./types";

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const WEEKDAYS_PT = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function isValidWindow(w: TimeWindow): boolean {
  return HM.test(w.from) && HM.test(w.to) && w.from <= w.to;
}

/** "HH:MM" dentro de alguma das janelas (inclusivo nas pontas). */
export function inWindows(time: string, windows: TimeWindow[]): boolean {
  return windows.some((w) => time >= w.from && time <= w.to);
}

function pushTarget(map: Map<string, TimeWindow[]>, date: string, w: TimeWindow) {
  const list = map.get(date) ?? [];
  if (!list.some((x) => x.from === w.from && x.to === w.to)) list.push(w);
  map.set(date, list);
}

export interface LongWeekend {
  start: string;
  end: string;
  names: string[];
  /** Dias úteis do bloco que viram folga por emenda (ex.: segunda antes de feriado na terça). */
  bridges: string[];
}

/** Dia que conta como folga para montar feriado prolongado. */
function isDayOffHoliday(e: HolidayEvent): boolean {
  if (e.kind === "observance") return false;
  return e.source.startsWith("br_") || e.source === "custom";
}

/**
 * Folgas prolongadas entre `from` e `to`. Com feriados de mais de uma cidade, cada uma tem as
 * suas: a quinta do Rio não se emenda com a terça de São Paulo. A folga que cabe inteira
 * dentro de outra não aparece.
 */
export function longWeekends(holidays: HolidayEvent[], from: string, to: string): LongWeekend[] {
  const lugares = [...new Set(holidays.flatMap((h) => (h.onde ? [h.onde] : [])))];
  if (lugares.length < 2) return folgasDe(holidays, from, to);
  const blocos = lugares.flatMap((l) =>
    folgasDe(
      holidays.filter((h) => !h.onde || h.onde === l),
      from,
      to,
    ),
  );
  const dentro = (a: LongWeekend, b: LongWeekend) => a.start >= b.start && a.end <= b.end;
  return blocos
    .filter((b, i) => blocos.every((o, j) => i === j || !dentro(b, o) || (dentro(o, b) && i < j)))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Folgas de um lugar: 3 dias seguidos ou mais, com pelo menos um feriado. Feriado na terça
 * puxa a segunda (emenda); na quinta, puxa a sexta.
 */
function folgasDe(holidays: HolidayEvent[], from: string, to: string): LongWeekend[] {
  const names = new Map<string, string[]>();
  for (const e of holidays.filter(isDayOffHoliday)) {
    for (let d = e.date; d <= e.endDate; d = addDays(d, 1)) {
      names.set(d, [...(names.get(d) ?? []), nomeDoFeriado(e)]);
    }
  }
  const off = new Set<string>(names.keys());
  for (const d of names.keys()) {
    const wd = weekday(d);
    if (wd === 2) off.add(addDays(d, -1));
    if (wd === 4) off.add(addDays(d, 1));
  }
  const isOff = (d: string) => off.has(d) || weekday(d) === 0 || weekday(d) === 6;

  const result: LongWeekend[] = [];
  let d = addDays(from, -6);
  const last = addDays(to, 6);
  while (d <= last) {
    if (!isOff(d)) {
      d = addDays(d, 1);
      continue;
    }
    const start = d;
    while (isOff(addDays(d, 1))) d = addDays(d, 1);
    const end = d;
    const blockNames: string[] = [];
    const bridges: string[] = [];
    for (let x = start; x <= end; x = addDays(x, 1)) {
      blockNames.push(...(names.get(x) ?? []));
      if (!names.has(x) && weekday(x) !== 0 && weekday(x) !== 6) bridges.push(x);
    }
    if (diffDays(start, end) >= 2 && blockNames.length && end >= from && start <= to) {
      result.push({ start, end, names: [...new Set(blockNames)], bridges });
    }
    d = addDays(end, 1);
  }
  return result;
}

/** Feriadões que começam depois de hoje e dentro das próximas `weeks` semanas. */
export function upcomingLongWeekends(
  holidays: HolidayEvent[],
  today: string,
  weeks = 8,
): LongWeekend[] {
  const last = addDays(today, weeks * 7);
  return longWeekends(holidays, addDays(today, 1), last).filter(
    (lw) => lw.start > today && lw.start <= last,
  );
}

/** Os dois dias de um trecho do feriadão: véspera e 1º dia, ou último dia e o seguinte. */
export const diasDoFeriadao = (leg: "outbound" | "return", lw: LongWeekend): string[] =>
  leg === "outbound" ? [addDays(lw.start, -1), lw.start] : [lw.end, addDays(lw.end, 1)];

/** Dias corridos de folga do feriadão. */
export function longWeekendDays(lw: LongWeekend): number {
  return diffDays(lw.start, lw.end) + 1;
}

/** "sex 20/11 a dom 22/11". */
export function describeLongWeekend(lw: LongWeekend): string {
  const d = (iso: string) => `${WEEKDAYS_PT[weekday(iso)].slice(0, 3)} ${fmt(iso)}`;
  return `${d(lw.start)} a ${d(lw.end)}`;
}

/** Sugestão de emenda em texto, ou null se o feriadão não pede dia útil de folga. */
export function bridgeSuggestion(lw: LongWeekend): string | null {
  if (!lw.bridges.length) return null;
  const days = lw.bridges.map((b) => `${WEEKDAYS_PT[weekday(b)]} ${fmt(b)}`).join(" e ");
  return `Emende ${days} e folgue ${longWeekendDays(lw)} dias seguidos.`;
}

export interface LongWeekendLeg {
  leg: "outbound" | "return";
  name: string;
  origin: string;
  destination: string;
  rule: Extract<MonitorRule, { kind: "dates" }>;
}

function slotOf(
  rule: { slots: readonly { weekday: number; from: string; to: string }[] },
  wd: number,
) {
  const s = rule.slots.find((x) => x.weekday === wd);
  if (!s) throw new Error(`Janela da ponte aérea sem o dia ${wd}`);
  return { from: s.from, to: s.to };
}

/**
 * Monitores de ida e volta de um feriadão com as janelas da ponte aérea:
 * ida SP → RJ na véspera à noite (janela de quinta) ou no 1º dia de manhã (janela de sexta);
 * volta RJ → SP no último dia à tarde (janela de domingo) ou no dia seguinte cedo (janela de segunda).
 */
export function longWeekendPlan(lw: LongWeekend): LongWeekendLeg[] {
  const go = PONTE_AEREA.spRio;
  const back = PONTE_AEREA.rioSp;
  const eve = addDays(lw.start, -1);
  const after = addDays(lw.end, 1);
  const label = `Feriadão ${fmt(lw.start)}`;
  return [
    {
      leg: "outbound",
      name: `${label} · ida`,
      origin: go.origin,
      destination: go.destination,
      rule: {
        kind: "dates",
        ranges: [
          { start: eve, end: eve, ...slotOf(go.rule, 4) },
          { start: lw.start, end: lw.start, ...slotOf(go.rule, 5) },
        ],
      },
    },
    {
      leg: "return",
      name: `${label} · volta`,
      origin: back.origin,
      destination: back.destination,
      rule: {
        kind: "dates",
        ranges: [
          { start: lw.end, end: lw.end, ...slotOf(back.rule, 0) },
          { start: after, end: after, ...slotOf(back.rule, 1) },
        ],
      },
    },
  ];
}

/** Horizonte (semanas) que cobre até o dia seguinte ao fim do feriadão. */
export function horizonFor(lw: LongWeekend, today: string): number {
  return Math.min(52, Math.max(1, Math.ceil(diffDays(today, addDays(lw.end, 1)) / 7)));
}

/**
 * Expande a regra em datas-alvo entre amanhã e o horizonte (em semanas).
 * `today` é a data local do usuário; datas são locais do aeroporto de origem.
 */
export function expandRule(
  rule: MonitorRule,
  opts: { today: string; horizonWeeks: number; holidays?: HolidayEvent[] },
): Target[] {
  const first = addDays(opts.today, 1);
  const last = addDays(opts.today, Math.max(1, opts.horizonWeeks) * 7);
  const map = new Map<string, TimeWindow[]>();

  if (rule.kind === "weekly") {
    for (let d = first; d <= last; d = addDays(d, 1)) {
      for (const s of rule.slots) {
        if (s.weekday === weekday(d) && isValidWindow(s)) {
          pushTarget(map, d, { from: s.from, to: s.to });
        }
      }
    }
  } else if (rule.kind === "dates") {
    for (const r of rule.ranges) {
      if (!isValidWindow(r) || r.end < r.start) continue;
      const a = r.start < first ? first : r.start;
      const b = r.end > last ? last : r.end;
      for (let d = a; d <= b; d = addDays(d, 1)) pushTarget(map, d, { from: r.from, to: r.to });
    }
  } else {
    const janelas = [rule.window, rule.secondWindow ?? rule.window];
    for (const lw of longWeekends(opts.holidays ?? [], first, last)) {
      diasDoFeriadao(rule.leg, lw).forEach((d, i) => {
        if (d >= first && d <= last && isValidWindow(janelas[i])) pushTarget(map, d, janelas[i]);
      });
    }
  }

  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, windows]) => ({ date, windows }));
}

/** Texto curto da regra para a lista, ex.: "segunda 00:00–08:00 · domingo 12:00–23:59". */
export function describeRule(rule: MonitorRule): string {
  const w = (x: TimeWindow) =>
    x.from === "00:00"
      ? `até ${x.to}`
      : x.to === "23:59"
        ? `a partir de ${x.from}`
        : `${x.from}–${x.to}`;
  if (rule.kind === "weekly") {
    return rule.slots.map((s) => `${WEEKDAYS_PT[s.weekday]} ${w(s)}`).join(" · ");
  }
  if (rule.kind === "dates") {
    return rule.ranges
      .map((r) => `${fmt(r.start)}${r.end !== r.start ? `–${fmt(r.end)}` : ""} ${w(r)}`)
      .join(" · ");
  }
  const [dia1, dia2] = HOLIDAY_DAYS[rule.leg];
  const trecho = `Feriadões, ${rule.leg === "outbound" ? "ida" : "volta"}: `;
  if (!rule.secondWindow) return `${trecho}${dia1} e ${dia2} ${w(rule.window)}`;
  return `${trecho}${dia1} ${w(rule.window)} · ${dia2} ${w(rule.secondWindow)}`;
}

/** Os dois dias de cada trecho do feriadão, em minúsculas (para frases). */
const HOLIDAY_DAYS = {
  outbound: ["véspera", "1º dia"],
  return: ["último dia", "dia seguinte"],
} as const;

/**
 * Horários do feriadão com as janelas da ponte aérea: ida na véspera à noite (janela
 * de quinta) ou no 1º dia de manhã (janela de sexta); volta no último dia à tarde
 * (janela de domingo) ou no dia seguinte cedo (janela de segunda).
 */
export function holidayWindows(leg: "outbound" | "return"): {
  window: TimeWindow;
  secondWindow: TimeWindow;
} {
  return leg === "outbound"
    ? { window: slotOf(PONTE_AEREA.spRio.rule, 4), secondWindow: slotOf(PONTE_AEREA.spRio.rule, 5) }
    : {
        window: slotOf(PONTE_AEREA.rioSp.rule, 0),
        secondWindow: slotOf(PONTE_AEREA.rioSp.rule, 1),
      };
}

function fmt(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** Janelas da ponte aérea semanal do dono (entrevista de 2026-10-29). */
export const PONTE_AEREA = {
  rioSp: {
    origin: "SDU",
    destination: "CGH",
    rule: {
      kind: "weekly",
      slots: [
        { weekday: 1, from: "00:00", to: "08:00" },
        { weekday: 0, from: "12:00", to: "23:59" },
      ],
    } satisfies MonitorRule,
  },
  spRio: {
    origin: "CGH",
    destination: "SDU",
    rule: {
      kind: "weekly",
      slots: [
        { weekday: 4, from: "18:00", to: "23:59" },
        { weekday: 5, from: "00:00", to: "13:00" },
      ],
    } satisfies MonitorRule,
  },
} as const;
