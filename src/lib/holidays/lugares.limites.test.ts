// Issue 127: feriados das outras cidades da rotina, nos casos que nenhum teste conferia
// (achados pela mutação, docs/piloto-mutacao.md). O comportamento conferido é o de hoje.
import { describe, expect, it } from "vitest";
import { folgaEm, getHolidays, type HolidayPreferences } from "./index";
import type { HolidayEvent } from "./types";

const em = (prefs: HolidayPreferences, date: string) =>
  getHolidays(2027, prefs).filter((h) => h.date === date);
const RJ = { uf: "RJ", city: "RJ-RJ" };
const SP = { uf: "SP", city: "SP-SP" };

describe("ponto facultativo escondido", () => {
  const TERCA_DE_CARNAVAL = "2027-02-09";

  it("a terça de Carnaval é facultativo nacional e feriado no Rio: escondido o primeiro, fica o do Rio, com o lugar", () => {
    const visto = (showOptional?: boolean) =>
      em({ ...SP, tambem: [SP, RJ], showOptional }, TERCA_DE_CARNAVAL);
    expect(visto()).toMatchObject([{ nacional: true }]);
    expect(visto()[0].onde).toBeUndefined();
    expect(visto(false)).toMatchObject([{ kind: "holiday", onde: "Rio de Janeiro" }]);
    expect(visto(false)[0].nacional).toBeUndefined();
  });

  it("no perfil do Rio vale o mesmo", () => {
    const [e] = em({ ...RJ, tambem: [RJ, SP], showOptional: false }, TERCA_DE_CARNAVAL);
    expect(e).toMatchObject({ kind: "holiday", onde: "Rio de Janeiro" });
    expect(e.nacional).toBeUndefined();
  });

  it("feriado nacional continua nacional, escondendo ou não os facultativos", () => {
    for (const showOptional of [undefined, false])
      expect(em({ ...SP, tambem: [RJ], showOptional }, "2027-04-21")).toMatchObject([
        { nacional: true },
      ]);
  });

  it("facultativo do estado de outra cidade da rotina: aparece ou some como os outros", () => {
    const AC = { uf: "AC", city: null };
    const DIA = "2027-11-17"; // Tratado de Petrópolis, facultativo no Acre
    expect(em({ ...SP, tambem: [AC] }, DIA)).toMatchObject([{ kind: "optional", onde: "Acre" }]);
    expect(em({ ...SP, tambem: [AC], showOptional: false }, DIA)).toEqual([]);
    // Esconder facultativos não esconde os feriados de lei da mesma cidade.
    expect(em({ ...RJ, tambem: [SP], showOptional: false }, "2027-01-25")).toMatchObject([
      { kind: "holiday", onde: "São Paulo" },
    ]);
  });
});

describe("é folga nesta cidade?", () => {
  const evento = (o: Partial<HolidayEvent>): HolidayEvent => ({
    key: "k",
    name: "Dia fictício",
    date: "2027-07-09",
    endDate: "2027-07-09",
    kind: "holiday",
    source: "br_state",
    region: "BR-SP",
    startsAtSunset: false,
    ...o,
  });

  it.each<[string, Partial<HolidayEvent>, boolean, boolean]>([
    ["nacional", { nacional: true, region: "BR", source: "br_national" }, true, true],
    ["do estado de São Paulo", {}, true, false],
    ["da cidade de São Paulo", { source: "br_city", region: "BR-SP-SP" }, true, false],
    ["da cidade do Rio", { source: "br_city", region: "BR-RJ-RJ" }, false, true],
    ["cadastrado pela pessoa", { source: "custom", region: "CUSTOM" }, true, true],
    ["data comemorativa, mesmo nacional", { nacional: true, kind: "observance" }, false, false],
  ])("%s", (_caso, o, emSp, noRio) => {
    expect([folgaEm(evento(o), SP), folgaEm(evento(o), RJ)]).toEqual([emSp, noRio]);
  });

  it("sem saber a cidade, vale só o estado", () => {
    const daCidade = evento({ source: "br_city", region: "BR-SP-SP" });
    expect(folgaEm(daCidade, { uf: "SP", city: null })).toBe(false);
    expect(folgaEm(evento({}), { uf: "SP", city: null })).toBe(true);
    expect(folgaEm(evento({ region: "BR-null" }), { uf: "SP", city: null })).toBe(false);
  });
});
