import { describe, expect, it } from "vitest";
import type { Offer } from "@/lib/prices/types";
import { telaDaAjuda, type Caso } from "./direitos";
import { casoDoEndereco, linhasDosVoos } from "./tela";

const VOO = { id: "11111111-1111-4111-8111-111111111111", booking_id: "b1" };

describe("o endereço da tela de ajuda", () => {
  it.each<Caso>([
    { tipo: "cancelado" },
    { tipo: "atrasado", minutos: 300 },
    { tipo: "mudou", para: "2027-01-21T23:30:00.000Z" },
  ])("volta igual ao que foi escrito: $tipo", (caso) => {
    const url = new URL(telaDaAjuda(VOO, caso), "http://app");
    expect(casoDoEndereco(Object.fromEntries(url.searchParams))).toEqual({ voo: VOO.id, caso });
  });
  it.each([
    {},
    { voo: "x", caso: "cancelado" },
    { voo: VOO.id, caso: "outro" },
    { voo: VOO.id, caso: "atrasado" },
    { voo: VOO.id, caso: "atrasado", minutos: "-5" },
    { voo: VOO.id, caso: "atrasado", minutos: "abc" },
    { voo: VOO.id, caso: "mudou", para: "amanhã" },
    { voo: [VOO.id, VOO.id], caso: "cancelado" },
  ])("endereço torto é recusado: %j", (busca) => {
    expect(casoDoEndereco(busca)).toBeNull();
  });
});

describe("os próximos voos na tela", () => {
  const oferta = (o: Partial<Offer>): Offer => ({
    date: "2027-01-14",
    time: "20:10",
    origin: "CGH",
    destination: "SDU",
    airline: "G3",
    flightNumber: "G3 1000",
    priceCents: 51234,
    currency: "BRL",
    transfers: 0,
    durationMin: 60,
    foundAt: null,
    bookingUrl: "https://www.google.com/travel/flights?x=1",
    ...o,
  });
  it("diz hoje, amanhã ou a data, a companhia e o preço", () => {
    const linhas = linhasDosVoos(
      [oferta({}), oferta({ date: "2027-01-15", time: "06:05" }), oferta({ date: "2027-01-21" })],
      "CGH",
      "2027-01-14T21:00:00Z",
    );
    expect(linhas.map((l) => [l.dia, l.hora])).toEqual([
      ["Hoje", "20:10"],
      ["Amanhã", "06:05"],
      ["qui 21/01", "20:10"],
    ]);
    expect(linhas[0]).toMatchObject({
      quem: "Gol G3 1000",
      preco: expect.stringMatching(/^R\$\s512,34$/),
      url: "https://www.google.com/travel/flights?x=1",
    });
  });
  it("link estranho não vira link", () => {
    expect(
      linhasDosVoos(
        [oferta({ bookingUrl: "javascript:alert(1)" })],
        "CGH",
        "2027-01-14T21:00:00Z",
      )[0].url,
    ).toBeNull();
  });
});
