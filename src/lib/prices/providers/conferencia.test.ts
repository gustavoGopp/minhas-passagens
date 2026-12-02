import { describe, expect, it } from "vitest";
import type { PriceSearch } from "./types";
import { parseDuffel } from "./duffel";
import { parseSerpApi } from "./serpapi";
import { parseTravelpayouts } from "./travelpayouts";

// PR 2 do plano de 02/12 (M6): resposta de fora é conferida na entrada.
// Preço em texto que não é número, negativo ou fora do formato: a data é recusada
// com mensagem (vira "falha da data", não preço gravado). Sem preço: o voo é pulado,
// como antes (Google Flights às vezes lista voo sem preço).
const q: PriceSearch = {
  origin: "SDU",
  destination: "CGH",
  dates: ["2026-11-09"],
  directOnly: true,
  originTimeZone: "America/Sao_Paulo",
};

const serp = (price: unknown) => ({
  best_flights: [
    {
      flights: [
        {
          departure_airport: { id: "SDU", time: "2026-11-09 06:05" },
          arrival_airport: { id: "CGH", time: "2026-11-09 07:10" },
          flight_number: "LA 3001",
        },
      ],
      total_duration: 65,
      ...(price === undefined ? {} : { price }),
    },
  ],
});

const duffel = (total_amount: unknown, total_currency: unknown = "BRL") => ({
  data: {
    offers: [
      {
        ...(total_amount === undefined ? {} : { total_amount }),
        total_currency,
        slices: [
          {
            duration: "PT1H05M",
            segments: [
              {
                departing_at: "2026-11-09T06:05:00",
                origin: { iata_code: "SDU" },
                destination: { iata_code: "CGH" },
                marketing_carrier: { iata_code: "LA" },
                marketing_carrier_flight_number: "3001",
              },
            ],
          },
        ],
      },
    ],
  },
});

const tp = (price: unknown) => ({
  currency: "brl",
  data: [
    {
      origin_airport: "SDU",
      destination_airport: "CGH",
      airline: "LA",
      flight_number: 3001,
      departure_at: "2026-11-09T06:05:00-03:00",
      ...(price === undefined ? {} : { price }),
    },
  ],
});

describe("SerpApi: resposta conferida", () => {
  it("preço em número vira centavos", () => {
    expect(parseSerpApi(serp(289.9), q)[0].priceCents).toBe(28990);
  });
  it.each([
    ["em texto", "289"],
    ["negativo", -10],
    ["não finito", Number.NaN],
  ])("preço %s é recusado com mensagem", (_, price) => {
    expect(() => parseSerpApi(serp(price), q)).toThrow(/SerpApi.*preço/);
  });
  it("sem preço: o voo é pulado", () => {
    expect(parseSerpApi(serp(undefined), q)).toEqual([]);
  });
  it("lista de voos que não é lista é recusada", () => {
    expect(() => parseSerpApi({ best_flights: "x" }, q)).toThrow(/SerpApi.*formato/);
  });
});

describe("Duffel: resposta conferida", () => {
  it("preço em texto decimal (formato da Duffel) vira centavos", () => {
    expect(parseDuffel(duffel("289.90"), q)[0].priceCents).toBe(28990);
  });
  it.each([
    ["em texto que não é número", "R$ 289"],
    ["negativo", "-10.00"],
    ["em número negativo", -10],
  ])("preço %s é recusado com mensagem", (_, total) => {
    expect(() => parseDuffel(duffel(total), q)).toThrow(/Duffel.*preço/);
  });
  it("moeda fora do formato é recusada", () => {
    expect(() => parseDuffel(duffel("289.90", "reais"), q)).toThrow(/Duffel.*formato/);
  });
  it("sem preço: a oferta é pulada", () => {
    expect(parseDuffel(duffel(undefined), q)).toEqual([]);
  });
});

describe("Travelpayouts: resposta conferida", () => {
  it("preço em número vira centavos", () => {
    expect(parseTravelpayouts(tp(289), q)[0].priceCents).toBe(28900);
  });
  it.each([
    ["em texto", "289"],
    ["negativo", -1],
  ])("preço %s é recusado com mensagem", (_, price) => {
    expect(() => parseTravelpayouts(tp(price), q)).toThrow(/Travelpayouts.*preço/);
  });
  it("sem preço: o voo é pulado", () => {
    expect(parseTravelpayouts(tp(undefined), q)).toEqual([]);
  });
});
