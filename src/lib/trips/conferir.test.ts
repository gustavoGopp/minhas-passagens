import { describe, expect, it } from "vitest";
import { resumoDaReserva } from "./conferir";

const reserva = {
  airline: "G3",
  locator: "ABC123",
  amount_cents: 45000,
  currency: "BRL",
  miles: null,
  purchased_on: "2026-11-10",
};

describe("resumo de uma reserva em Conferir (nota embaixo da linha de viagem)", () => {
  it("companhia, localizador, valor e data da compra com ano", () => {
    expect(resumoDaReserva(reserva)).toBe(
      "Gol, localizador ABC123, R$ 450,00, comprada em 10/11/2026",
    );
  });

  it("com milhas e sem localizador nem data", () => {
    expect(
      resumoDaReserva({
        ...reserva,
        locator: null,
        amount_cents: null,
        miles: 12000,
        purchased_on: null,
      }),
    ).toBe("Gol, 12.000 milhas");
  });
});
