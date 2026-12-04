import { describe, expect, it } from "vitest";
import { campoDoErro, faltaCompanhia, mensagemNoCampo } from "./campo-do-erro";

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

// M2 da auditoria de telas: no Manual a companhia começa sem escolha e precisa ser escolhida.
describe("companhia que falta escolher", () => {
  const trecho = (airline: string) => ({ airline, origin: "SDU", destination: "CGH" });

  it("vazia na passagem: aponta a Companhia", () => {
    expect(faltaCompanhia({ airline: "", legs: [trecho("")] })).toEqual({
      chave: "airline",
      nome: "Companhia",
    });
  });

  it("só espaços conta como vazia", () => {
    expect(faltaCompanhia({ airline: "  ", legs: [trecho("G3")] })).toEqual({
      chave: "airline",
      nome: "Companhia",
    });
  });

  it("vazia só no trecho 2: aponta a companhia desse trecho", () => {
    expect(faltaCompanhia({ airline: "G3", legs: [trecho("G3"), trecho("")] })).toEqual({
      chave: "legs.1.airline",
      nome: "Trecho 2, Companhia do trecho",
    });
  });

  it("escolhida na passagem e nos trechos: nada a apontar", () => {
    expect(faltaCompanhia({ airline: "G3", legs: [trecho("G3"), trecho("AD")] })).toBeNull();
  });

  it("dado sem a forma de uma passagem: fica para o esquema recusar", () => {
    expect(faltaCompanhia(null)).toBeNull();
    expect(faltaCompanhia("texto")).toBeNull();
    expect(faltaCompanhia({ legs: "x" })).toBeNull();
    expect(faltaCompanhia({ airline: 3, legs: [] })).toBeNull();
  });
});
