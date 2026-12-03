import { describe, expect, it } from "vitest";
import {
  compararComOutraFonte,
  horariosDaJanela,
  intervalosDoCalendario,
  pedacosDaRodada,
  type RodadaAnterior,
} from "./calendario";

describe("intervalo do calendário: de 60 a 150 dias à frente", () => {
  it("numa busca só, pede o intervalo inteiro", () => {
    expect(intervalosDoCalendario("2027-03-01", 1)).toEqual([
      { inicio: "2027-04-30", fim: "2027-07-29" },
    ]);
  });

  it("em dois pedaços, cobre as mesmas datas sem buraco e sem repetir dia", () => {
    expect(intervalosDoCalendario("2027-03-01", 2)).toEqual([
      { inicio: "2027-04-30", fim: "2027-06-14" },
      { inicio: "2027-06-15", fim: "2027-07-29" },
    ]);
  });
});

describe("quantos pedaços a rodada pede", () => {
  const boa: RodadaAnterior = {
    requests: 1,
    error: null,
    range_start: "2027-04-30",
    range_end: "2027-07-29",
    first_date: "2027-04-30",
    last_date: "2027-07-29",
  };

  it("sem rodada anterior, uma busca", () => {
    expect(pedacosDaRodada([])).toBe(1);
  });

  it("a anterior veio inteira: continua com uma busca", () => {
    expect(pedacosDaRodada([boa])).toBe(1);
    // Um ou outro dia sem voo na ponta não é corte.
    expect(pedacosDaRodada([{ ...boa, first_date: "2027-05-02", last_date: "2027-07-25" }])).toBe(
      1,
    );
  });

  it("a anterior veio com erro: divide em duas", () => {
    expect(
      pedacosDaRodada([{ ...boa, error: "Unsupported range.", first_date: null, last_date: null }]),
    ).toBe(2);
    expect(pedacosDaRodada([{ ...boa, error: "formato inesperado" }])).toBe(2);
  });

  it("a anterior veio cortada (faltou mais de uma semana numa ponta): divide em duas", () => {
    expect(pedacosDaRodada([{ ...boa, last_date: "2027-06-30" }])).toBe(2);
    expect(pedacosDaRodada([{ ...boa, first_date: "2027-05-20" }])).toBe(2);
  });

  it("a anterior veio sem nenhuma data: divide em duas", () => {
    expect(pedacosDaRodada([{ ...boa, first_date: null, last_date: null }])).toBe(2);
  });

  it("a anterior já foi em dois pedaços: continua em dois", () => {
    expect(pedacosDaRodada([boa, boa])).toBe(2);
  });

  it("rodada pulada (sem busca) não decide nada", () => {
    expect(pedacosDaRodada([{ ...boa, requests: 0, error: "cota do mês" }])).toBe(1);
  });
});

describe("filtro de horário do calendário", () => {
  const dia = (date: string, from: string, to: string) => ({ date, windows: [{ from, to }] });

  it("uma janela só, em horas cheias, vira o filtro (a hora final é a última hora de partida)", () => {
    expect(
      horariosDaJanela([dia("2027-05-03", "06:00", "10:00"), dia("2027-05-10", "06:00", "10:00")]),
    ).toBe("6,9");
    expect(horariosDaJanela([dia("2027-05-03", "12:00", "23:59")])).toBe("12,23");
    expect(horariosDaJanela([dia("2027-05-03", "00:00", "08:00")])).toBe("0,7");
  });

  it("janelas diferentes entre os dias, mais de uma janela no dia ou hora quebrada: sem filtro", () => {
    expect(
      horariosDaJanela([dia("2027-05-03", "00:00", "08:00"), dia("2027-05-02", "12:00", "23:59")]),
    ).toBeNull();
    expect(
      horariosDaJanela([
        {
          date: "2027-05-03",
          windows: [
            { from: "06:00", to: "10:00" },
            { from: "18:00", to: "22:00" },
          ],
        },
      ]),
    ).toBeNull();
    expect(horariosDaJanela([dia("2027-05-03", "06:30", "10:00")])).toBeNull();
    expect(horariosDaJanela([dia("2027-05-03", "06:00", "10:15")])).toBeNull();
    expect(horariosDaJanela([])).toBeNull();
  });
});

describe("comparação com a outra fonte nos dias de interesse", () => {
  const precos = [
    { date: "2027-05-03", priceCents: 30000 },
    { date: "2027-05-04", priceCents: 10000 }, // não é dia de interesse
    { date: "2027-05-10", priceCents: 24000 },
    { date: "2027-05-17", priceCents: 26000 },
    { date: "2027-05-24", priceCents: 50000 },
  ];
  const interesse = ["2027-05-03", "2027-05-10", "2027-05-17", "2027-05-24", "2027-05-31"];

  it("conta só os dias de interesse e separa mais barato, igual e mais caro", () => {
    const tp = new Map([
      ["2027-05-03", 24000], // calendário 6000 mais caro
      ["2027-05-04", 99999], // fora do interesse
      ["2027-05-10", 24000], // igual
      ["2027-05-17", 30000], // calendário 4000 mais barato
      ["2027-05-31", 20000], // o calendário não trouxe
    ]);
    expect(compararComOutraFonte(precos, interesse, tp)).toEqual({
      interest_dates: 5,
      interest_priced: 4,
      interest_tp: 3,
      cheaper: 1,
      equal_price: 1,
      pricier: 1,
      median_diff_cents: 0,
    });
  });

  it("mediana com número par de dias é a média das duas do meio, arredondada", () => {
    const tp = new Map([
      ["2027-05-03", 24000], // +6000
      ["2027-05-10", 23999], // +1
    ]);
    expect(compararComOutraFonte(precos, interesse, tp).median_diff_cents).toBe(3001);
  });

  it("sem nenhum dia nas duas fontes, não há diferença a informar", () => {
    expect(compararComOutraFonte(precos, interesse, new Map())).toMatchObject({
      interest_tp: 0,
      median_diff_cents: null,
    });
  });
});
