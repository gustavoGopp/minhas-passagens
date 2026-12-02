import { describe, expect, it } from "vitest";
import type { ExtractedBooking } from "@/lib/extract/schema";
import { draftFromExtraction } from "./draft";

// Tabela aprovada pelo dono em 02/12: compra com milhas e sem valor em dinheiro
// é compra com milhas, seja qual for a forma que a leitura informou.
// Caso real: Azul, 15.360 pontos + R$ 102,04, lida como "site da companhia",
// aparecia como "Valor pago: Não informado".
const base: ExtractedBooking = {
  locator: "ABC123",
  airline_code: "AD",
  seller: "Azul",
  channel: "airline",
  total_amount: null,
  currency: "BRL",
  miles: null,
  taxes_amount: null,
  purchased_on: "2026-11-02",
  status: "active",
  flights: [
    {
      airline_code: "AD",
      flight_number: "AD 4231",
      origin_iata: "CGH",
      destination_iata: "SDU",
      departure_local: "2027-02-12T08:30",
      arrival_local: "2027-02-12T09:30",
      passenger: null,
    },
  ],
};

type Linha = {
  milhas: number | null;
  valor: number | null;
  taxas: number | null;
  lida: ExtractedBooking["channel"];
  gravada: ExtractedBooking["channel"];
};

const TABELA: Linha[] = [
  { milhas: 15360, valor: null, taxas: 102.04, lida: "airline", gravada: "miles" },
  { milhas: 15360, valor: null, taxas: null, lida: "agency", gravada: "miles" },
  { milhas: null, valor: 343.32, taxas: null, lida: "airline", gravada: "airline" },
  { milhas: 10000, valor: 500, taxas: 50, lida: "airline", gravada: "airline" },
  { milhas: 0, valor: null, taxas: null, lida: "airline", gravada: "airline" },
];

describe("forma de compra de passagem lida com milhas", () => {
  it.each(TABELA)(
    "milhas $milhas, valor $valor, taxas $taxas, lida $lida → $gravada",
    ({ milhas, valor, taxas, lida, gravada }) => {
      const d = draftFromExtraction(
        { ...base, miles: milhas, total_amount: valor, taxes_amount: taxas, channel: lida },
        "email",
      );
      expect(d.channel).toBe(gravada);
    },
  );

  it("o caso real fica com as milhas e as taxas, sem valor em dinheiro", () => {
    const d = draftFromExtraction({ ...base, miles: 15360, taxes_amount: 102.04 }, "email");
    expect(d).toMatchObject({ channel: "miles", miles: "15360", taxes: "102,04", amount: "" });
  });
});
