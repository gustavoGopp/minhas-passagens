import { describe, expect, it } from "vitest";
import {
  brazilCityHolidays,
  brazilNationalHolidays,
  brazilStateHolidays,
  christianObservances,
  listCities,
  listStates,
} from "./brazil";

const byKey = (year: number) => new Map(brazilNationalHolidays(year).map((e) => [e.key, e]));

describe("feriados nacionais", () => {
  it("calcula os móveis de 2026 a partir da Páscoa (05/04)", () => {
    const h = byKey(2026);
    expect(h.get("br:carnaval-segunda")?.date).toBe("2026-02-16");
    expect(h.get("br:carnaval-terca")?.date).toBe("2026-02-17");
    expect(h.get("br:paixao")?.date).toBe("2026-04-03");
    expect(h.get("br:corpus-christi")?.date).toBe("2026-06-04");
  });

  it("trata Carnaval e Corpus Christi como ponto facultativo, não feriado de lei", () => {
    const h = byKey(2026);
    expect(h.get("br:carnaval-terca")?.kind).toBe("optional");
    expect(h.get("br:corpus-christi")?.kind).toBe("optional");
    expect(h.get("br:tiradentes")?.kind).toBe("holiday");
  });

  it("inclui 20 de novembro só a partir de 2024 (Lei 14.759/2023)", () => {
    expect(byKey(2023).has("br:consciencia-negra")).toBe(false);
    expect(byKey(2024).get("br:consciencia-negra")?.date).toBe("2024-11-20");
  });

  it("tem 13 eventos em 2026 (9 fixos + Consciência Negra + Paixão + 4 facultativos - ...)", () => {
    const list = brazilNationalHolidays(2026);
    expect(list.filter((e) => e.kind === "holiday")).toHaveLength(10);
    expect(list.filter((e) => e.kind === "optional")).toHaveLength(4);
  });
});

describe("feriados estaduais e municipais", () => {
  it("lista as 27 UFs e cidades da semente", () => {
    expect(listStates()).toHaveLength(27);
    expect(listCities("SP").map((c) => c.code)).toEqual(["SP-SP"]);
  });

  it("SP: 9 de julho; cidade de São Paulo: 25 de janeiro e Corpus Christi como feriado", () => {
    expect(brazilStateHolidays(2026, "SP").map((e) => e.date)).toEqual(["2026-07-09"]);
    const city = brazilCityHolidays(2026, "SP-SP");
    expect(city.find((e) => e.date === "2026-01-25")?.name).toBe("Aniversário da Cidade");
    expect(city.find((e) => e.name === "Corpus Christi")).toMatchObject({
      date: "2026-06-04",
      kind: "holiday",
    });
  });

  it("RJ: São Jorge, terça de Carnaval e Dia do Comércio (3ª terça de outubro)", () => {
    const rj = brazilStateHolidays(2026, "RJ");
    expect(rj.find((e) => e.name === "Dia de São Jorge")?.date).toBe("2026-04-23");
    expect(rj.find((e) => e.name === "Carnaval")?.date).toBe("2026-02-17");
    expect(rj.find((e) => e.name === "Dia do Comércio")).toMatchObject({
      date: "2026-10-20",
      kind: "observance",
    });
    expect(brazilCityHolidays(2026, "RJ-RJ")[0]).toMatchObject({
      date: "2026-01-20",
      name: "Dia de São Sebastião",
    });
  });

  it("SC: Santa Catarina passa para o domingo seguinte", () => {
    const sc = brazilStateHolidays(2026, "SC");
    // 11/08/2026 é terça; vai para domingo 16/08.
    expect(sc.find((e) => e.name === "Dia de Santa Catarina")?.date).toBe("2026-08-16");
  });

  it("UF ou cidade desconhecida devolve lista vazia", () => {
    expect(brazilStateHolidays(2026, "XX")).toEqual([]);
    expect(brazilCityHolidays(2026, "XX-YY")).toEqual([]);
  });
});

// Issue 64: a mutação mostrou que nome, chave, tipo e validade passavam sem conferência.
// As datas de 2026 vêm do calendário (Páscoa em 05/04/2026), não da saída do código.
describe("feriados nacionais de 2026, um por um", () => {
  const esperado: [chave: string, nome: string, data: string, tipo: "holiday" | "optional"][] = [
    ["br:confraternizacao", "Confraternização Universal", "2026-01-01", "holiday"],
    ["br:carnaval-segunda", "Carnaval (segunda)", "2026-02-16", "optional"],
    ["br:carnaval-terca", "Carnaval (terça)", "2026-02-17", "optional"],
    ["br:cinzas", "Quarta-feira de Cinzas", "2026-02-18", "optional"],
    ["br:paixao", "Sexta-feira da Paixão", "2026-04-03", "holiday"],
    ["br:tiradentes", "Tiradentes", "2026-04-21", "holiday"],
    ["br:trabalho", "Dia do Trabalho", "2026-05-01", "holiday"],
    ["br:corpus-christi", "Corpus Christi", "2026-06-04", "optional"],
    ["br:independencia", "Independência do Brasil", "2026-09-07", "holiday"],
    ["br:aparecida", "Nossa Senhora Aparecida", "2026-10-12", "holiday"],
    ["br:finados", "Finados", "2026-11-02", "holiday"],
    ["br:republica", "Proclamação da República", "2026-11-15", "holiday"],
    ["br:consciencia-negra", "Dia da Consciência Negra", "2026-11-20", "holiday"],
    ["br:natal", "Natal", "2026-12-25", "holiday"],
  ];

  it("chave, nome, data e tipo (feriado ou ponto facultativo), em ordem de data", () => {
    expect(brazilNationalHolidays(2026).map((e) => [e.key, e.name, e.date, e.kind])).toEqual(
      esperado,
    );
  });

  it("todos são nacionais, de um dia só e não começam na véspera", () => {
    for (const e of brazilNationalHolidays(2026)) {
      expect(e).toMatchObject({
        source: "br_national",
        region: "BR",
        endDate: e.date,
        startsAtSunset: false,
      });
    }
  });
});

describe("datas cristãs de 2026", () => {
  it("Ramos, Páscoa, Ascensão e Pentecostes, como data comemorativa", () => {
    expect(christianObservances(2026).map((e) => [e.key, e.name, e.date])).toEqual([
      ["christian:ramos", "Domingo de Ramos", "2026-03-29"],
      ["christian:pascoa", "Páscoa", "2026-04-05"],
      ["christian:ascensao", "Ascensão do Senhor", "2026-05-14"],
      ["christian:pentecostes", "Pentecostes", "2026-05-24"],
    ]);
    for (const e of christianObservances(2026)) {
      expect(e).toMatchObject({
        kind: "observance",
        source: "christian",
        region: "CHRISTIAN",
        endDate: e.date,
        startsAtSunset: false,
      });
    }
  });
});

describe("feriado regional só vale a partir da lei que o criou", () => {
  it("RJ: São Jorge (lei de 05/03/2008) não existe em 2007 e existe em 2008", () => {
    const temSaoJorge = (ano: number) =>
      brazilStateHolidays(ano, "RJ").some((e) => e.name === "Dia de São Jorge");
    expect(temSaoJorge(2007)).toBe(false);
    expect(temSaoJorge(2008)).toBe(true);
  });

  it("RJ: terça de Carnaval (lei de 14/05/2008) só vale em 2009, porque o Carnaval de 2008 foi antes da lei", () => {
    const carnaval = (ano: number) =>
      brazilStateHolidays(ano, "RJ").find((e) => e.name === "Carnaval")?.date;
    expect(carnaval(2008)).toBeUndefined();
    expect(carnaval(2009)).toBe("2009-02-24");
  });

  it("ES: Nossa Senhora da Penha (lei de 04/07/2019) começa em 2020", () => {
    const penha = (ano: number) =>
      brazilStateHolidays(ano, "ES").find((e) => e.name === "Dia de Nossa Senhora da Penha")?.date;
    expect(penha(2019)).toBeUndefined();
    expect(penha(2020)).toBe("2020-04-20");
  });

  it("São Paulo, cidade: Consciência Negra (lei de 07/01/2004) não existe em 2003", () => {
    const tem = (ano: number) =>
      brazilCityHolidays(ano, "SP-SP").some((e) => e.name === "Dia da Consciência Negra");
    expect(tem(2003)).toBe(false);
    expect(tem(2004)).toBe(true);
  });
});

describe("identificação do feriado regional", () => {
  // A chave é o que fica gravado quando o dono esconde um feriado: se mudar, ele reaparece.
  it("estadual: chave, região e fonte", () => {
    expect(brazilStateHolidays(2026, "SP")).toEqual([
      {
        key: "uf:BR-SP:revolucao-constitucionalista",
        name: "Revolução Constitucionalista",
        date: "2026-07-09",
        endDate: "2026-07-09",
        kind: "holiday",
        source: "br_state",
        region: "BR-SP",
        startsAtSunset: false,
      },
    ]);
  });

  it("municipal: chave, região e fonte", () => {
    expect(brazilCityHolidays(2026, "SP-SP").find((e) => e.date === "2026-01-25")).toEqual({
      key: "city:BR-SP-SP:aniversario-da-cidade",
      name: "Aniversário da Cidade",
      date: "2026-01-25",
      endDate: "2026-01-25",
      kind: "holiday",
      source: "br_city",
      region: "BR-SP-SP",
      startsAtSunset: false,
    });
  });

  it("nome com acento, espaço e sinal vira chave só com letras, números e hífen", () => {
    const chaves = brazilStateHolidays(2026, "TO").map((e) => e.key);
    expect(chaves).toContain("uf:BR-TO:nossa-senhora-da-natividade");
    expect(chaves).toContain("uf:BR-TO:criacao-do-estado");
  });

  it("SC: quando 25/11 já cai no domingo, o feriado fica no próprio dia", () => {
    // 25/11/2029 é domingo.
    const sc = brazilStateHolidays(2029, "SC");
    expect(sc.find((e) => e.name === "Dia de Santa Catarina de Alexandria")?.date).toBe(
      "2029-11-25",
    );
  });

  it("estados em ordem de sigla e cidades em ordem de nome", () => {
    const ufs = listStates().map((s) => s.uf);
    expect(ufs).toEqual([...ufs].sort());
    expect(ufs[0]).toBe("AC");
    expect(listStates().find((s) => s.uf === "SP")?.name).toBe("São Paulo");
    expect(listCities().map((c) => c.name)).toEqual([
      "Belo Horizonte",
      "Curitiba",
      "Goiânia",
      "Recife",
      "Rio de Janeiro",
      "São Paulo",
    ]);
    expect(listCities("RJ")).toEqual([{ code: "RJ-RJ", uf: "RJ", name: "Rio de Janeiro" }]);
  });
});
