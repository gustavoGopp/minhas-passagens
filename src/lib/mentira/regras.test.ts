import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/holidays/dates";
import type { Offer } from "@/lib/prices/types";
import {
  escolherNaSemana,
  aConferirHoje,
  foraDoPadrao,
  rotaDaPonte,
  sobraDoMes,
  vooParaComprar,
} from "./regras";

// As 10 regras de "Quando o app compraria", aprovadas pelo dono em 24/12/2026.
// Cada teste é uma linha da tabela: https://claude.ai/artifact/7yhcxPn8TJS6xahchK5j6W
const HOJE = "2027-01-11"; // segunda
const MONITOR = { target_cents: 25000, margin_cents: 5000, margin_pct: null };
const escolha = (
  precos: { date: string; cents: number }[],
  over: { qual?: "ida" | "volta"; datas?: string[]; monitor?: typeof MONITOR } = {},
) =>
  escolherNaSemana({
    hoje: HOJE,
    qual: over.qual ?? "ida",
    datas: over.datas ?? precos.map((p) => p.date),
    precos: precos.map((p) => ({ ...p, monitor: over.monitor ?? MONITOR })),
  });
const em = (dias: number) => addDays(HOJE, dias);

describe("quando o app compraria", () => {
  it("preço bom: R$ 240 daqui a 9 semanas, com alvo de R$ 250", () => {
    expect(escolha([{ date: em(63), cents: 24000 }])).toMatchObject({
      date: em(63),
      cents: 24000,
      tetoCents: 25000,
    });
    expect(escolha([{ date: em(63), cents: 25000 }])).not.toBeNull();
    expect(escolha([{ date: em(63), cents: 25001 }])).toBeNull();
  });

  it("preço quase bom, com tempo: R$ 285 daqui a 6 semanas espera", () => {
    expect(escolha([{ date: em(42), cents: 28500 }])).toBeNull();
    expect(escolha([{ date: em(22), cents: 28500 }])).toBeNull();
  });

  it("preço quase bom, prazo chegando: de 15 a 21 dias aceita até R$ 300", () => {
    expect(escolha([{ date: em(21), cents: 28500 }])?.tetoCents).toBe(30000);
    expect(escolha([{ date: em(15), cents: 30000 }])).not.toBeNull();
    expect(escolha([{ date: em(15), cents: 30001 }])).toBeNull();
  });

  it("prazo curto: de 8 a 14 dias aceita até R$ 400", () => {
    expect(escolha([{ date: em(12), cents: 38000 }])?.tetoCents).toBe(40000);
    expect(escolha([{ date: em(14), cents: 40000 }])).not.toBeNull();
    expect(escolha([{ date: em(8), cents: 40000 }])).not.toBeNull();
  });

  it("caro demais: R$ 460 a 12 dias não compra", () => {
    expect(escolha([{ date: em(12), cents: 46000 }])).toBeNull();
  });

  it("em cima da hora: menos de 8 dias nunca compra", () => {
    expect(escolha([{ date: em(7), cents: 10000 }])).toBeNull();
    expect(escolha([{ date: em(5), cents: 10000 }])).toBeNull();
  });

  it("dois voos parecidos: até R$ 30 de diferença, volta na quinta e ida na segunda", () => {
    const quinta = "2027-03-11";
    const sexta = "2027-03-12";
    const volta = (q: number, s: number) =>
      escolha(
        [
          { date: quinta, cents: q },
          { date: sexta, cents: s },
        ],
        { qual: "volta" },
      )?.date;
    expect(volta(24500, 22500)).toBe(quinta);
    expect(volta(24500, 21500)).toBe(quinta);
    expect(volta(24500, 21499)).toBe(sexta);
    // A preferida acima do teto não entra, mesmo com diferença pequena.
    expect(volta(25500, 24000)).toBe(sexta);
    const domingo = "2027-03-07";
    const segunda = "2027-03-08";
    expect(
      escolha([
        { date: domingo, cents: 22500 },
        { date: segunda, cents: 24500 },
      ])?.date,
    ).toBe(segunda);
  });

  it("o alvo é o do monitor: com alvo de R$ 380 e margem de R$ 50, o prazo curto não aperta", () => {
    const monitor = { target_cents: 38000, margin_cents: 5000, margin_pct: null };
    expect(escolha([{ date: em(60), cents: 38000 }], { monitor })?.tetoCents).toBe(38000);
    expect(escolha([{ date: em(12), cents: 43000 }], { monitor })?.tetoCents).toBe(43000);
  });

  it("só as datas que ainda faltam na semana", () => {
    expect(escolha([{ date: em(63), cents: 20000 }], { datas: [em(64)] })).toBeNull();
  });
});

const oferta = (over: Partial<Offer> = {}): Offer => ({
  date: em(63),
  time: "07:00",
  origin: "SDU",
  destination: "CGH",
  airline: "G3",
  flightNumber: "G3 1001",
  priceCents: 24000,
  currency: "BRL",
  transfers: 0,
  durationMin: 65,
  foundAt: null,
  ...over,
});

describe("preço conferido na hora", () => {
  const teto = 25000;
  it("preço velho: acima do teto na hora, não conta", () => {
    expect(vooParaComprar([oferta({ priceCents: 26000 })], em(63), teto)).toBeNull();
    expect(vooParaComprar([], em(63), teto)).toBeNull();
  });
  it("fica com o mais barato da data", () => {
    const v = vooParaComprar(
      [
        oferta(),
        oferta({ time: "06:30", priceCents: 23000 }),
        oferta({ date: em(64), priceCents: 1 }),
      ],
      em(63),
      teto,
    );
    expect(v?.time).toBe("06:30");
  });
  it("voo fora do padrão: conexão, outro aeroporto, outra moeda ou sem número, nunca", () => {
    expect(foraDoPadrao(oferta())).toBe(false);
    expect(foraDoPadrao(oferta({ transfers: 1 }))).toBe(true);
    expect(foraDoPadrao(oferta({ origin: "GIG" }))).toBe(true);
    expect(foraDoPadrao(oferta({ destination: "GRU" }))).toBe(true);
    expect(foraDoPadrao(oferta({ currency: "USD" }))).toBe(true);
    expect(foraDoPadrao(oferta({ flightNumber: null }))).toBe(true);
    expect(vooParaComprar([oferta({ transfers: 1 })], em(63), teto)).toBeNull();
  });
  it("só a ponte entre Santos Dumont e Congonhas", () => {
    expect(rotaDaPonte({ origin: "SDU", destination: "CGH" })).toBe(true);
    expect(rotaDaPonte({ origin: "CGH", destination: "SDU" })).toBe(true);
    expect(rotaDaPonte({ origin: "GIG", destination: "CGH" })).toBe(false);
    expect(rotaDaPonte({ origin: "SDU", destination: "GRU" })).toBe(false);
  });
});

it("só usa as buscas que sobram do calendário de preços até o fim do mês", () => {
  // 01/03: faltam 31 dias, 6 buscas por dia ficam reservadas.
  expect(sobraDoMes(240, "2027-03-01T12:00:00Z")).toBe(54);
  expect(sobraDoMes(186, "2027-03-01T12:00:00Z")).toBe(0);
  expect(sobraDoMes(100, "2027-03-01T12:00:00Z")).toBe(0);
  expect(sobraDoMes(10, "2027-02-28T12:00:00Z")).toBe(4);
});

it("voo a até 21 dias é conferido todo dia; dos outros, um por dia, em rodízio", () => {
  const item = (dias: number, conferidoEm: string | null) => ({ date: em(dias), conferidoEm });
  const longeNovo = item(60, null);
  const longeOntem = item(40, "2027-01-10T11:00:00Z");
  const longeAntigo = item(50, "2027-01-05T11:00:00Z");
  const pertoOntem = item(20, "2027-01-10T11:00:00Z");
  const maisPerto = item(9, "2027-01-10T11:00:00Z");
  expect(aConferirHoje([longeNovo, longeOntem, longeAntigo, pertoOntem, maisPerto], HOJE)).toEqual([
    maisPerto,
    pertoOntem,
    longeNovo,
  ]);
  expect(aConferirHoje([longeOntem, longeAntigo], HOJE)).toEqual([longeAntigo]);
});
