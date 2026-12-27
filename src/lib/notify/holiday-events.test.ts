import { describe, expect, it } from "vitest";
import { holidaysAround, overridesFromRows } from "@/lib/holidays";
import {
  bridgeSuggestion,
  describeLongWeekend,
  expandRule,
  horizonFor,
  longWeekendPlan,
  longWeekends,
  upcomingLongWeekends,
} from "@/lib/prices/rule";
import { monitorInputSchema } from "@/lib/prices/schema";
import type { FlightRow } from "@/lib/trips/draft";
import { holidaysNearFlight } from "./holiday-events";

const prefs = { uf: "SP", showOptional: true, showJewish: true };
const holidays = holidaysAround("2026-11-03", prefs);

const flight = (id: string, departs_at: string, booking_id = "b1"): FlightRow =>
  ({
    id,
    booking_id,
    airline: "G3",
    flight_number: "G3 1000",
    origin: "CGH",
    destination: "SDU",
    departs_at,
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ignore_missing_leg: false,
  }) as FlightRow;

describe("feriados do usuário", () => {
  it("aplica ajustes vindos do banco", () => {
    const hidden = holidaysAround(
      "2026-11-03",
      prefs,
      overridesFromRows([{ action: "hide", date: "2026-11-20", event_key: null }]),
    );
    expect(hidden.some((h) => h.date === "2026-11-20")).toBe(false);
    const added = holidaysAround(
      "2026-11-03",
      {},
      overridesFromRows([{ action: "add", date: "2026-11-11", name: "Aniversário da cidade" }]),
    );
    expect(added.find((h) => h.date === "2026-11-11")?.source).toBe("custom");
  });
});

describe("feriadões e emendas", () => {
  it("lista os próximos feriadões das próximas 8 semanas", () => {
    const lw = upcomingLongWeekends(holidays, "2026-11-03", 8);
    expect(lw.map((x) => [x.start, x.end])).toEqual([
      ["2026-11-20", "2026-11-22"],
      ["2026-12-25", "2026-12-27"],
    ]);
    expect(describeLongWeekend(lw[0])).toBe("sex 20/11 a dom 22/11");
    expect(bridgeSuggestion(lw[0])).toBeNull();
  });

  it("marca a emenda (sexta depois de Corpus Christi, segunda antes de terça)", () => {
    const y = holidaysAround("2027-01-01", prefs);
    const all = longWeekends(y, "2027-05-01", "2027-10-31");
    const corpus = all.find((x) => x.start === "2027-05-27")!;
    expect(corpus.bridges).toEqual(["2027-05-28"]);
    expect(bridgeSuggestion(corpus)).toBe("Emende sexta 28/05 e folgue 4 dias seguidos.");
    expect(all.find((x) => x.start === "2027-09-04")?.bridges).toEqual(["2027-09-06"]);
  });

  it("não repete feriadão que já começou", () => {
    expect(upcomingLongWeekends(holidays, "2026-11-21", 8)[0].start).toBe("2026-12-25");
  });
});

describe("monitor do feriadão", () => {
  const [lw] = upcomingLongWeekends(holidays, "2026-11-03", 8);
  const [ida, volta] = longWeekendPlan(lw);

  it("usa as janelas da ponte aérea para ida e volta", () => {
    expect(ida).toMatchObject({ origin: "CGH", destination: "SDU", name: "Feriadão 20/11 · ida" });
    expect(ida.rule.ranges).toEqual([
      { start: "2026-11-19", end: "2026-11-19", from: "18:00", to: "23:59" },
      { start: "2026-11-20", end: "2026-11-20", from: "00:00", to: "13:00" },
    ]);
    expect(volta).toMatchObject({ origin: "SDU", destination: "CGH" });
    expect(volta.rule.ranges).toEqual([
      { start: "2026-11-22", end: "2026-11-22", from: "12:00", to: "23:59" },
      { start: "2026-11-23", end: "2026-11-23", from: "00:00", to: "08:00" },
    ]);
  });

  it("o horizonte cobre a volta e o monitor passa no schema", () => {
    const h = horizonFor(lw, "2026-11-03");
    expect(h).toBe(3);
    const targets = expandRule(volta.rule, { today: "2026-11-03", horizonWeeks: h });
    expect(targets.map((t) => t.date)).toEqual(["2026-11-22", "2026-11-23"]);
    const parsed = monitorInputSchema.safeParse({
      name: ida.name,
      kind: "dates",
      origin: ida.origin,
      destination: ida.destination,
      rule: ida.rule,
      horizon_weeks: h,
      target_cents: 25000,
      margin_cents: 5000,
      margin_pct: null,
      airlines: ["AD", "G3", "LA"],
      allow_connections: false,
      max_duration_min: null,
      frequency: "daily",
      provider: "travelpayouts",
      active: true,
    });
    expect(parsed.success).toBe(true);
  });
});

describe("selo de feriado perto do voo", () => {
  it("feriado a até 3 dias, pela data local da origem", () => {
    // Quinta 19/11 às 22h em SP (01h UTC de 20/11): véspera da Consciência Negra.
    const f = flight("f1", "2026-11-20T01:00:00Z");
    expect(holidaysNearFlight(holidays, f).map((h) => h.date)).toContain("2026-11-20");
    expect(holidaysNearFlight(holidays, flight("longe", "2026-11-10T12:00:00Z"))).toEqual([]);
  });

  it("não põe selo por data comemorativa (Chanucá)", () => {
    expect(holidaysNearFlight(holidays, flight("f", "2026-12-08T12:00:00Z"))).toEqual([]);
  });
});
