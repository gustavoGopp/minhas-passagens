import { describe, expect, it } from "vitest";
import { brazilNationalHolidays } from "./brazil";
import {
  getHolidays,
  holidaysAround,
  holidaysBetween,
  holidaysNear,
  overridesFromRows,
  type HolidayEvent,
} from "./index";

describe("getHolidays", () => {
  it("mescla Corpus Christi nacional facultativo com o municipal de São Paulo, ficando feriado", () => {
    const list = getHolidays(2026, { uf: "SP", city: "SP-SP" });
    const cc = list.filter((e) => e.date === "2026-06-04");
    expect(cc).toHaveLength(1);
    expect(cc[0].kind).toBe("holiday");
  });

  it("não duplica a Consciência Negra nacional e municipal", () => {
    const list = getHolidays(2026, { uf: "SP", city: "SP-SP" });
    expect(list.filter((e) => e.date === "2026-11-20")).toHaveLength(1);
  });

  it("esconde pontos facultativos quando o usuário pede", () => {
    const list = getHolidays(2026, { showOptional: false });
    expect(list.some((e) => e.kind === "optional")).toBe(false);
  });

  it("inclui judaicos e cristãos só quando ativados", () => {
    expect(getHolidays(2026).some((e) => e.source === "jewish")).toBe(false);
    expect(getHolidays(2026, { showJewish: true }).some((e) => e.key === "jewish:yom-kipur")).toBe(
      true,
    );
    expect(
      getHolidays(2026, { showChristian: true }).some((e) => e.key === "christian:pentecostes"),
    ).toBe(true);
  });

  it("aplica overrides: adiciona feriado próprio e esconde um evento", () => {
    const list = getHolidays(2026, {}, [
      { action: "add", date: "2026-08-15", name: "Padroeira da minha cidade", kind: "holiday" },
      { action: "hide", date: "2026-02-18", key: "br:cinzas" },
    ]);
    expect(list.find((e) => e.date === "2026-08-15")).toMatchObject({
      source: "custom",
      name: "Padroeira da minha cidade",
    });
    expect(list.some((e) => e.key === "br:cinzas")).toBe(false);
  });
});

describe("holidaysNear", () => {
  it("acha feriados a até N dias de uma viagem", () => {
    const list = getHolidays(2026, { uf: "SP" });
    // Quinta 09/07/2026 é feriado em SP; voo de quarta 08/07 está a 1 dia.
    expect(holidaysNear(list, "2026-07-08", 1).map((e) => e.name)).toContain(
      "Revolução Constitucionalista",
    );
    expect(holidaysNear(list, "2026-07-01", 1)).toEqual([]);
  });
});

// Issue 64: regras que a mutação mostrou sem conferência. Cada teste abaixo foi visto
// falhar com o defeito correspondente plantado no código.

describe("getHolidays: o que entra na lista", () => {
  it("sem preferências, traz os 14 nacionais e nada cristão nem judaico", () => {
    const lista = getHolidays(2026);
    expect(lista.map((e) => e.key)).toEqual(brazilNationalHolidays(2026).map((e) => e.key));
    expect(lista).toHaveLength(14);
    expect(lista.every((e) => e.source === "br_national")).toBe(true);
  });

  it("pontos facultativos aparecem se o dono não disser nada ou disser que quer ver", () => {
    const facultativos = [
      "br:carnaval-segunda",
      "br:carnaval-terca",
      "br:cinzas",
      "br:corpus-christi",
    ];
    for (const prefs of [{}, { showOptional: true }, { showOptional: undefined }]) {
      const chaves = getHolidays(2026, prefs)
        .filter((e) => e.kind === "optional")
        .map((e) => e.key);
      expect(chaves).toEqual(facultativos);
    }
  });

  it("esconder pontos facultativos tira só os 4 e deixa os 10 feriados", () => {
    const lista = getHolidays(2026, { showOptional: false });
    expect(lista).toHaveLength(10);
    expect(lista.every((e) => e.kind === "holiday")).toBe(true);
    expect(lista.map((e) => e.key)).toContain("br:tiradentes");
  });

  it("esconder pontos facultativos não esconde o facultativo que é feriado na cidade", () => {
    const lista = getHolidays(2026, { uf: "SP", city: "SP-SP", showOptional: false });
    expect(lista.find((e) => e.date === "2026-06-04")).toMatchObject({
      name: "Corpus Christi",
      kind: "holiday",
      source: "br_city",
    });
  });

  it("mesmo nome no mesmo dia e mesmo tipo: fica o nacional", () => {
    const lista = getHolidays(2026, { uf: "SP", city: "SP-SP" });
    expect(lista.filter((e) => e.date === "2026-11-20")).toMatchObject([
      { key: "br:consciencia-negra", source: "br_national" },
    ]);
  });

  it("RJ: a terça de Carnaval estadual (feriado) fica no lugar do ponto facultativo nacional", () => {
    const lista = getHolidays(2026, { uf: "RJ" });
    expect(lista.filter((e) => e.date === "2026-02-17")).toMatchObject([
      { key: "uf:BR-RJ:carnaval", kind: "holiday", source: "br_state" },
    ]);
  });

  it("nomes diferentes no mesmo dia ficam os dois", () => {
    const lista = getHolidays(2026, { uf: "AL" });
    expect(lista.filter((e) => e.date === "2026-11-20").map((e) => e.key)).toEqual([
      "br:consciencia-negra",
      "uf:BR-AL:morte-de-zumbi-dos-palmares",
    ]);
  });

  it("datas cristãs só entram quando ligadas", () => {
    expect(getHolidays(2026).some((e) => e.source === "christian")).toBe(false);
    expect(getHolidays(2026, { showChristian: false }).some((e) => e.source === "christian")).toBe(
      false,
    );
  });

  it("calendário judaico de Israel só quando o dono escolhe", () => {
    const regioes = (prefs: Parameters<typeof getHolidays>[1]) => [
      ...new Set(
        getHolidays(2026, prefs)
          .filter((e) => e.source === "jewish")
          .map((e) => e.region),
      ),
    ];
    expect(regioes({ showJewish: true })).toEqual(["JEWISH-DIASPORA"]);
    expect(regioes({ showJewish: true, jewishIsrael: true })).toEqual(["JEWISH-IL"]);
  });

  it("a lista sai em ordem de data; no mesmo dia, o tipo mais forte vem antes", () => {
    const lista = getHolidays(2026, {}, [
      { action: "add", date: "2026-04-21", name: "Data comemorativa", kind: "observance" },
      { action: "add", date: "2026-04-21", name: "Ponto do dono", kind: "optional" },
      { action: "add", date: "2026-03-01", name: "No meio do ano" },
    ]);
    const datas = lista.map((e) => e.date);
    expect(datas).toEqual([...datas].sort());
    expect(lista.filter((e) => e.date === "2026-04-21").map((e) => e.kind)).toEqual([
      "holiday",
      "optional",
      "observance",
    ]);
  });
});

describe("getHolidays: feriados que o dono acrescenta à mão", () => {
  it("feriado próprio sem tipo nem chave: vira feriado, com chave feita da data e do nome", () => {
    const lista = getHolidays(2026, {}, [
      { action: "add", date: "2026-06-24", name: "São João (Festa da Rua)" },
    ]);
    expect(lista.find((e) => e.date === "2026-06-24")).toEqual({
      key: "custom:2026-06-24:sao joao",
      name: "São João (Festa da Rua)",
      date: "2026-06-24",
      endDate: "2026-06-24",
      kind: "holiday",
      source: "custom",
      region: "CUSTOM",
      startsAtSunset: false,
    });
    expect(lista).toHaveLength(15);
  });

  it("feriado próprio com tipo e chave: os dois são respeitados", () => {
    const lista = getHolidays(2026, {}, [
      {
        action: "add",
        date: "2026-08-15",
        name: "Padroeira",
        kind: "optional",
        key: "minha:padroeira",
      },
    ]);
    expect(lista.find((e) => e.date === "2026-08-15")).toMatchObject({
      key: "minha:padroeira",
      kind: "optional",
    });
  });

  it("acréscimo sem nome é ignorado", () => {
    const lista = getHolidays(2026, {}, [
      { action: "add", date: "2026-08-15" },
      { action: "add", date: "2026-08-16", name: "" },
      { action: "add", date: "2026-08-17", name: null },
    ]);
    expect(lista).toEqual(getHolidays(2026));
  });

  it("acréscimo de outro ano não entra neste ano, só no dele", () => {
    const ajustes = [{ action: "add" as const, date: "2027-08-15", name: "Padroeira" }];
    expect(getHolidays(2026, {}, ajustes).some((e) => e.source === "custom")).toBe(false);
    expect(getHolidays(2027, {}, ajustes).filter((e) => e.source === "custom")).toMatchObject([
      { date: "2027-08-15", name: "Padroeira" },
    ]);
  });
});

describe("getHolidays: feriados que o dono esconde", () => {
  const al = { uf: "AL" };

  it("esconder pela chave tira só aquele evento, não o outro do mesmo dia", () => {
    const lista = getHolidays(2026, al, [
      { action: "hide", date: "2026-11-20", key: "uf:BR-AL:morte-de-zumbi-dos-palmares" },
    ]);
    expect(lista.filter((e) => e.date === "2026-11-20").map((e) => e.key)).toEqual([
      "br:consciencia-negra",
    ]);
    expect(lista).toHaveLength(getHolidays(2026, al).length - 1);
  });

  it("chave certa com data errada não esconde nada", () => {
    const lista = getHolidays(2026, al, [
      { action: "hide", date: "2026-11-19", key: "br:consciencia-negra" },
    ]);
    expect(lista).toEqual(getHolidays(2026, al));
  });

  it("esconder sem chave tira tudo daquele dia, e só daquele dia", () => {
    for (const key of [undefined, null, ""]) {
      const lista = getHolidays(2026, al, [{ action: "hide", date: "2026-11-20", key }]);
      expect(lista.some((e) => e.date === "2026-11-20")).toBe(false);
      expect(lista).toHaveLength(getHolidays(2026, al).length - 2);
    }
  });

  it("esconder com chave que não existe naquele dia não tira nada", () => {
    const lista = getHolidays(2026, al, [
      { action: "hide", date: "2026-11-20", key: "br:tiradentes" },
    ]);
    expect(lista).toEqual(getHolidays(2026, al));
  });
});

function evento(date: string, extra: Partial<HolidayEvent> = {}): HolidayEvent {
  return {
    key: `teste:${date}`,
    name: `Evento de ${date}`,
    date,
    endDate: date,
    kind: "holiday",
    source: "custom",
    region: "CUSTOM",
    startsAtSunset: false,
    ...extra,
  };
}

describe("holidaysBetween: os dias das pontas contam", () => {
  const umDia = [evento("2026-07-09")];
  const doisDias = [evento("2026-04-02", { endDate: "2026-04-03" })];

  it.each([
    ["só o próprio dia", "2026-07-09", "2026-07-09", true],
    ["feriado no último dia do intervalo", "2026-07-01", "2026-07-09", true],
    ["feriado no primeiro dia do intervalo", "2026-07-09", "2026-07-20", true],
    ["intervalo começa no dia seguinte", "2026-07-10", "2026-07-20", false],
    ["intervalo termina na véspera", "2026-07-01", "2026-07-08", false],
  ])("evento de um dia: %s", (_caso, de, ate, dentro) => {
    expect(holidaysBetween(umDia, de, ate)).toEqual(dentro ? umDia : []);
  });

  it.each([
    ["intervalo começa no último dia do evento", "2026-04-03", "2026-04-10", true],
    ["intervalo começa depois do evento", "2026-04-04", "2026-04-10", false],
    ["intervalo termina no primeiro dia do evento", "2026-03-20", "2026-04-02", true],
    ["intervalo termina antes do evento", "2026-03-20", "2026-04-01", false],
  ])("evento de dois dias: %s", (_caso, de, ate, dentro) => {
    expect(holidaysBetween(doisDias, de, ate)).toEqual(dentro ? doisDias : []);
  });
});

describe("holidaysNear: janela de dias em volta do voo", () => {
  const dias = ["2026-07-05", "2026-07-06", "2026-07-09", "2026-07-12", "2026-07-13"];
  const lista = dias.map((d) => evento(d));

  it("3 dias: entram o 3º dia antes e o 3º depois; o 4º antes e o 4º depois ficam fora", () => {
    expect(holidaysNear(lista, "2026-07-09", 3).map((e) => e.date)).toEqual([
      "2026-07-06",
      "2026-07-09",
      "2026-07-12",
    ]);
  });

  it("4 dias: as duas pontas passam a entrar", () => {
    expect(holidaysNear(lista, "2026-07-09", 4).map((e) => e.date)).toEqual(dias);
  });

  it("0 dias: só o feriado no dia do voo", () => {
    expect(holidaysNear(lista, "2026-07-09", 0).map((e) => e.date)).toEqual(["2026-07-09"]);
    expect(holidaysNear(lista, "2026-07-08", 0)).toEqual([]);
  });

  it("a janela vale para os dois lados: feriado só antes ou só depois do voo", () => {
    expect(holidaysNear([evento("2026-07-06")], "2026-07-09", 3)).toHaveLength(1);
    expect(holidaysNear([evento("2026-07-12")], "2026-07-09", 3)).toHaveLength(1);
  });

  it("data comemorativa não conta, a não ser que comece ao pôr do sol da véspera", () => {
    const comemorativa = evento("2026-07-09", { key: "a", kind: "observance" });
    const aoPorDoSol = evento("2026-07-09", { key: "b", kind: "observance", startsAtSunset: true });
    const facultativo = evento("2026-07-09", { key: "c", kind: "optional" });
    const feriado = evento("2026-07-09", { key: "d" });
    expect(
      holidaysNear([comemorativa, aoPorDoSol, facultativo, feriado], "2026-07-09", 1).map(
        (e) => e.key,
      ),
    ).toEqual(["b", "c", "d"]);
  });
});

describe("overridesFromRows: ajustes gravados no banco", () => {
  it("linha de esconder e linha de acrescentar viram os ajustes certos", () => {
    expect(
      overridesFromRows([
        { action: "hide", date: "2026-02-18", event_key: "br:cinzas" },
        { action: "add", date: "2026-08-15", name: "Padroeira", kind: "optional" },
      ]),
    ).toEqual([
      { action: "hide", date: "2026-02-18", key: "br:cinzas", name: null, kind: null },
      { action: "add", date: "2026-08-15", key: null, name: "Padroeira", kind: "optional" },
    ]);
  });

  it("os ajustes do banco funcionam em getHolidays", () => {
    const ajustes = overridesFromRows([
      { action: "hide", date: "2026-02-18", event_key: "br:cinzas", name: null, kind: null },
      { action: "add", date: "2026-08-15", event_key: null, name: "Padroeira", kind: null },
    ]);
    const lista = getHolidays(2026, {}, ajustes);
    expect(lista.some((e) => e.key === "br:cinzas")).toBe(false);
    expect(lista.find((e) => e.date === "2026-08-15")).toMatchObject({
      name: "Padroeira",
      kind: "holiday",
    });
  });
});

describe("holidaysAround: este ano e o seguinte", () => {
  it("traz os feriados do ano de hoje e do ano seguinte, e de nenhum outro", () => {
    const lista = holidaysAround("2026-12-03");
    expect([...new Set(lista.map((e) => e.date.slice(0, 4)))]).toEqual(["2026", "2027"]);
    expect(lista.map((e) => e.date)).toContain("2026-12-25");
    expect(lista.map((e) => e.date)).toContain("2027-04-21");
    expect(lista).toHaveLength(28);
  });

  it("usa as preferências e os ajustes do dono nos dois anos", () => {
    const lista = holidaysAround("2026-12-03", { uf: "SP", showOptional: false }, [
      { action: "hide", date: "2027-04-21", key: "br:tiradentes" },
    ]);
    expect(lista.map((e) => e.date)).toContain("2027-07-09");
    expect(lista.some((e) => e.kind === "optional")).toBe(false);
    expect(lista.some((e) => e.date === "2027-04-21")).toBe(false);
    expect(lista.map((e) => e.date)).toContain("2026-04-21");
  });
});
