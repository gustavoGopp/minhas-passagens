import { describe, expect, it } from "vitest";
import { holidaysNearFlight } from "@/lib/notify/holiday-events";
import { PONTE_AEREA, upcomingLongWeekends } from "@/lib/prices/rule";
import { getHolidays, type HolidayPreferences } from "./index";
import { lugaresDaRotina } from "./lugares";

const ida = { active: true, ...PONTE_AEREA.rioSp };
const volta = { active: true, ...PONTE_AEREA.spRio };
const tambem = lugaresDaRotina([ida, volta]);
const em = (prefs: HolidayPreferences, date: string) =>
  getHolidays(2027, prefs).filter((h) => h.date === date);

describe("cidades da rotina", () => {
  it("as duas pontas dos monitores de toda semana, sem repetir; Guarulhos é São Paulo", () => {
    const RIO = { uf: "RJ", city: "RJ-RJ" };
    const SP = { uf: "SP", city: "SP-SP" };
    expect(tambem).toEqual([RIO, SP]);
    expect(lugaresDaRotina([{ ...ida, origin: "GIG", destination: "GRU" }])).toEqual([RIO, SP]);
  });

  it("monitor pausado, de datas ou de feriadão não conta", () => {
    expect(lugaresDaRotina([{ ...ida, active: false }])).toEqual([]);
    expect(lugaresDaRotina([{ ...ida, rule: { kind: "dates", ranges: [] } }])).toEqual([]);
  });

  it("aeroporto fora da lista é ignorado", () => {
    expect(lugaresDaRotina([{ ...ida, origin: "XXX", destination: "LIS" }])).toEqual([]);
  });
});

describe("feriados das duas pontas (issue 125)", () => {
  const SP = { uf: "SP", city: "SP-SP", tambem };
  const RJ = { uf: "RJ", city: "RJ-RJ", tambem };

  it("perfil em SP: São Jorge aparece perto do voo e vira feriadão", () => {
    const h = getHolidays(2027, SP);
    const voo = { origin: "SDU", departs_at: "2027-04-23T13:00:00Z" };
    expect(holidaysNearFlight(h, voo).map((x) => x.name)).toContain("Dia de São Jorge");
    expect(upcomingLongWeekends(h, "2027-04-20", 1)).toMatchObject([
      { start: "2027-04-23", end: "2027-04-25" },
    ]);
  });

  it("folgas de cidades diferentes não se somam num feriadão só (janeiro de 2028)", () => {
    const blocos = upcomingLongWeekends(getHolidays(2028, SP), "2028-01-10", 4);
    expect(blocos.map((b) => [b.start, b.end])).toEqual([
      ["2028-01-20", "2028-01-23"],
      ["2028-01-22", "2028-01-25"],
    ]);
  });

  it("perfil no Rio: 25/01 e 09/07 aparecem, com a cidade", () => {
    expect(em(RJ, "2027-01-25")).toMatchObject([{ onde: "São Paulo" }]);
    expect(em(RJ, "2027-07-09")).toMatchObject([{ onde: "São Paulo" }]);
  });

  it("feriado nacional não repete nem ganha cidade", () => {
    for (const p of [SP, RJ])
      for (const d of ["2027-02-09", "2027-05-27", "2027-11-20"]) {
        const lista = em(p, d);
        expect(lista).toHaveLength(1);
        expect(lista[0].onde).toBeUndefined();
      }
  });

  it("esconder um feriado continua valendo depois que a outra cidade entra", () => {
    const so = getHolidays(2027, { uf: "SP", city: "SP-SP" });
    const chaves = new Set(getHolidays(2027, SP).map((h) => `${h.date}|${h.key}`));
    expect(so.filter((h) => !chaves.has(`${h.date}|${h.key}`))).toEqual([]);
  });

  it("sem outra cidade, nada muda", () => {
    expect(getHolidays(2027, { uf: "SP", city: "SP-SP", tambem: [] }).some((h) => h.onde)).toBe(
      false,
    );
  });
});
