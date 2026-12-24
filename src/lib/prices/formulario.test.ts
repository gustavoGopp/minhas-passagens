import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { datasParaChecar, diaComSemana, NOMES_DOS_DIAS, resumoDasOpcoes } from "./formulario";
import { PONTE_AEREA } from "./rule";

// Textos do formulário de monitor (repaginação de Preços): sem jargão, com o dia
// da semana à vista e com aviso quando o monitor não tem data para checar.

const holidays = [...getHolidays(2026, { uf: "SP" }), ...getHolidays(2027, { uf: "SP" })];

describe("diaComSemana", () => {
  it("mostra o dia da semana por extenso e a data curta", () => {
    expect(diaComSemana("2026-12-10")).toBe("quinta, 10/12");
    expect(diaComSemana("2027-01-03")).toBe("domingo, 03/01");
  });

  it("data vazia ou que não existe: nada", () => {
    expect(diaComSemana("")).toBe("");
    expect(diaComSemana("2026-02-31")).toBe("");
    expect(diaComSemana("10/12/2026")).toBe("");
  });
});

describe("resumoDasOpcoes", () => {
  it("o padrão da ponte aérea em uma linha", () => {
    expect(
      resumoDasOpcoes({
        airlines: ["AD", "G3", "LA"],
        allow_connections: false,
        max_duration_min: null,
        frequency: "daily",
        provider: "travelpayouts",
      }),
    ).toBe("Azul, Gol e LATAM · só direto · todo dia às 7h · fonte grátis");
  });

  it("sem companhia marcada, com conexão, duração e outra fonte", () => {
    expect(
      resumoDasOpcoes({
        airlines: [],
        allow_connections: true,
        max_duration_min: 180,
        frequency: "weekly",
        provider: "serpapi",
      }),
    ).toBe("Todas as companhias · com conexão · até 180 min de voo · toda segunda às 7h · SerpApi");
  });

  it("uma companhia só", () => {
    expect(
      resumoDasOpcoes({
        airlines: ["G3"],
        allow_connections: false,
        max_duration_min: null,
        frequency: "twice_daily",
        provider: "serpapi",
      }),
    ).toBe("Gol · só direto · 2 vezes por dia (7h e 19h) · SerpApi");
  });
});

describe("datasParaChecar", () => {
  const base = {
    horizonWeeks: 8,
    frequency: "daily",
    provider: "travelpayouts",
    today: "2026-12-01",
  } as const;

  it("conta as datas e as consultas por mês, em palavras", () => {
    const r = datasParaChecar({ ...base, rule: PONTE_AEREA.rioSp.rule });
    expect(r).toEqual({
      n: 16,
      problema: false,
      texto: "16 datas para checar, cerca de 480 consultas por mês. Grátis.",
    });
  });

  it("mais datas do que uma checagem olha: conta só as que ela vai olhar", () => {
    const r = datasParaChecar({ ...base, horizonWeeks: 52, rule: PONTE_AEREA.rioSp.rule });
    expect(r.n).toBe(60);
    expect(r.texto).toBe(
      "60 datas para checar (as mais próximas, de 104), cerca de 1.800 consultas por mês. Grátis.",
    );
  });

  it("datas que já passaram: avisa que não há nada para checar", () => {
    const r = datasParaChecar({
      ...base,
      rule: {
        kind: "dates",
        ranges: [{ start: "2026-11-20", end: "2026-11-22", from: "00:00", to: "23:59" }],
      },
    });
    expect(r.n).toBe(0);
    expect(r.problema).toBe(true);
    expect(r.texto).toBe(
      "Nenhuma data para checar: as datas já passaram ou ficam depois das próximas 8 semanas.",
    );
  });

  it("data em branco também não tem o que checar", () => {
    const r = datasParaChecar({
      ...base,
      rule: { kind: "dates", ranges: [{ start: "", end: "", from: "00:00", to: "23:59" }] },
    });
    expect(r.n).toBe(0);
    expect(r.problema).toBe(true);
    expect(r.texto).toBe("Nenhuma data para checar: escolha a data.");
  });

  it("semanal sem dia: pede um dia", () => {
    const r = datasParaChecar({ ...base, rule: { kind: "weekly", slots: [] } });
    expect(r.texto).toBe("Nenhuma data para checar: inclua pelo menos um dia da semana.");
  });

  it("feriadão: conta com os feriados; sem feriadão no período, avisa", () => {
    const rule = {
      kind: "holiday",
      leg: "outbound",
      window: { from: "18:00", to: "23:59" },
      secondWindow: { from: "00:00", to: "13:00" },
    } as const;
    // De 02/11/2026, 4 semanas: Consciência Negra (sexta 20/11) dá véspera e 1º dia.
    expect(
      datasParaChecar({ ...base, today: "2026-11-02", horizonWeeks: 4, rule, holidays }).n,
    ).toBe(2);
    const r = datasParaChecar({ ...base, today: "2027-07-12", horizonWeeks: 3, rule, holidays });
    expect(r.texto).toBe("Nenhuma data para checar: não há feriadão nas próximas 3 semanas.");
  });

  it("fonte com cota: avisa quando passa das consultas grátis e quanto custa", () => {
    const r = datasParaChecar({ ...base, provider: "serpapi", rule: PONTE_AEREA.rioSp.rule });
    expect(r.problema).toBe(true);
    expect(r.texto).toBe(
      "16 datas para checar, cerca de 480 consultas por mês. Passa das 250 grátis do SerpApi: cerca de US$ 5,75 por mês na sua conta.",
    );
  });
});

describe("NOMES_DOS_DIAS", () => {
  it("nomeia os dois dias de cada trecho do feriadão", () => {
    expect(NOMES_DOS_DIAS.outbound).toEqual(["Véspera", "1º dia"]);
    expect(NOMES_DOS_DIAS.return).toEqual(["Último dia", "Dia seguinte"]);
  });
});
