import { describe, expect, it } from "vitest";
import { campoDoErro, mensagemNoCampo } from "./campo-do-erro";

// M1 da auditoria de telas: o erro diz o campo, com o nome que está na tela.
describe("campo do erro do formulário de passagem", () => {
  it.each([
    [["legs", 0, "origin"], "legs.0.origin", "Trecho 1, De"],
    [["legs", 0, "destination"], "legs.0.destination", "Trecho 1, Para"],
    [["legs", 1, "departure_local"], "legs.1.departure_local", "Trecho 2, Partida"],
    [["legs", 1, "arrival_local"], "legs.1.arrival_local", "Trecho 2, Chegada"],
    [["legs", 0, "flight_number"], "legs.0.flight_number", "Trecho 1, Voo"],
    [["legs", 0, "origin_place"], "legs.0.origin_place", "Trecho 1, Ponto de embarque"],
    [["airline"], "airline", "Companhia"],
    [["amount"], "amount", "Valor pago"],
    [["taxes"], "taxes", "Taxas"],
    [["miles"], "miles", "Milhas"],
    [["currency"], "currency", "Moeda"],
    [["purchased_on"], "purchased_on", "Data da compra"],
    [["confirm_unknown_airports"], "confirm_unknown_airports", "Conferi os horários"],
  ])("%j vira %s (%s)", (path, chave, nome) => {
    expect(campoDoErro(path)).toEqual({ chave, nome });
  });

  it("caminho que a tela não conhece: sem campo (a mensagem fica só no fim)", () => {
    expect(campoDoErro([])).toBeNull();
    expect(campoDoErro(["legs"])).toBeNull();
    expect(campoDoErro(["legs", 0, "passenger"])).toBeNull();
    expect(campoDoErro(["id"])).toBeNull();
  });
});

describe("mensagem com o nome do campo na frente", () => {
  it("põe o nome do campo antes da mensagem", () => {
    expect(
      mensagemNoCampo("Trecho 1, De", "Use o código de 3 letras do aeroporto (ex.: SDU)"),
    ).toBe("Trecho 1, De: Use o código de 3 letras do aeroporto (ex.: SDU)");
  });

  it("não repete o nome quando a mensagem já começa por ele", () => {
    expect(mensagemNoCampo("Milhas", "Milhas: só números")).toBe("Milhas: só números");
    expect(mensagemNoCampo("Trecho 2, Ponto de embarque", "Ponto de embarque: até 80 letras")).toBe(
      "Trecho 2, Ponto de embarque: até 80 letras",
    );
  });
});
