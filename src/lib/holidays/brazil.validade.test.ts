import { describe, expect, it, vi } from "vitest";

// Issue 64: os limites do período de validade de um feriado regional.
// Na semente de verdade nenhuma regra começa no próprio dia do feriado e nenhuma tem
// fim. Por isso este arquivo troca a semente por um estado fictício ("ZZ"), só para
// conferir o primeiro e o último dia. O comportamento conferido é o do código de hoje:
// o feriado vale a partir do dia de início (inclusive) e deixa de valer no dia do fim.
vi.mock("@/data/feriados-regionais.json", () => ({
  default: {
    source: "fictícia, só para teste",
    states: {
      ZZ: {
        name: "Estado fictício",
        rules: [
          {
            rule: { type: "fixed", month: 6, day: 15 },
            name: "Começa no próprio dia",
            kind: "holiday",
            from: "2010-06-15",
          },
          {
            rule: { type: "fixed", month: 3, day: 10 },
            name: "Tem fim",
            kind: "holiday",
            to: "2020-03-10",
          },
          {
            rule: { type: "fixed", month: 9, day: 1 },
            name: "Começo e fim (2012 - 2014)",
            kind: "optional",
            from: "2012-01-01",
            to: "2015-01-01",
            note: "Só de 2012 a 2014",
          },
          { rule: { type: "fixed", month: 1, day: 2 }, name: "Sem prazo", kind: "holiday" },
        ],
      },
    },
    cities: {},
  },
}));

const { brazilStateHolidays } = await import("./brazil");

const nomes = (ano: number) => brazilStateHolidays(ano, "ZZ").map((e) => e.name);

describe("período de validade do feriado regional (dados fictícios)", () => {
  it("antes do início não aparece; no dia do início já aparece", () => {
    expect(nomes(2009)).not.toContain("Começa no próprio dia");
    expect(nomes(2010)).toContain("Começa no próprio dia");
    expect(nomes(2011)).toContain("Começa no próprio dia");
  });

  it("aparece até a véspera do fim; no dia do fim e depois não aparece", () => {
    expect(nomes(2019)).toContain("Tem fim");
    expect(nomes(2020)).not.toContain("Tem fim");
    expect(nomes(2021)).not.toContain("Tem fim");
  });

  it("com começo e fim, só aparece nos anos de dentro", () => {
    const entre = "Começo e fim (2012 - 2014)";
    const anos = [2011, 2012, 2013, 2014, 2015, 2016];
    expect(anos.filter((a) => nomes(a).includes(entre))).toEqual([2012, 2013, 2014]);
  });

  it("sem prazo aparece em qualquer ano", () => {
    for (const ano of [1950, 2009, 2020, 2100]) expect(nomes(ano)).toContain("Sem prazo");
  });

  it("a lista de um ano traz só os que valem naquele ano, com tipo e observação", () => {
    expect(brazilStateHolidays(2013, "ZZ")).toEqual([
      {
        key: "uf:BR-ZZ:comeca-no-proprio-dia",
        name: "Começa no próprio dia",
        date: "2013-06-15",
        endDate: "2013-06-15",
        kind: "holiday",
        source: "br_state",
        region: "BR-ZZ",
        startsAtSunset: false,
      },
      {
        key: "uf:BR-ZZ:tem-fim",
        name: "Tem fim",
        date: "2013-03-10",
        endDate: "2013-03-10",
        kind: "holiday",
        source: "br_state",
        region: "BR-ZZ",
        startsAtSunset: false,
      },
      {
        // Sinais seguidos viram um hífen só, e a chave não termina em hífen.
        key: "uf:BR-ZZ:comeco-e-fim-2012-2014",
        name: "Começo e fim (2012 - 2014)",
        date: "2013-09-01",
        endDate: "2013-09-01",
        kind: "optional",
        source: "br_state",
        region: "BR-ZZ",
        startsAtSunset: false,
        note: "Só de 2012 a 2014",
      },
      {
        key: "uf:BR-ZZ:sem-prazo",
        name: "Sem prazo",
        date: "2013-01-02",
        endDate: "2013-01-02",
        kind: "holiday",
        source: "br_state",
        region: "BR-ZZ",
        startsAtSunset: false,
      },
    ]);
  });
});
