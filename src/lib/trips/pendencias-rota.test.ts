import { describe, expect, it } from "vitest";
import { rotaDaVolta } from "./pendencias";

// "Adicionar trecho" abre Nova passagem já com a rota (plano da repaginação, item 7).
describe("rota da volta não comprada", () => {
  it("volta para o aeroporto de onde a ida saiu, se ele é da cidade de casa", () => {
    expect(rotaDaVolta({ origin: "SDU", destination: "SSA" }, "Rio de Janeiro")).toEqual({
      de: "SSA",
      para: "SDU",
    });
  });

  it("cidade de casa com um aeroporto só: ele", () => {
    expect(rotaDaVolta({ origin: "GRU", destination: "SSA" }, "Porto Alegre")).toEqual({
      de: "SSA",
      para: "POA",
    });
  });

  it("cidade de casa com mais de um aeroporto e a ida saiu de outra cidade: só a origem", () => {
    expect(rotaDaVolta({ origin: "POA", destination: "SSA" }, "Rio de Janeiro")).toEqual({
      de: "SSA",
      para: null,
    });
  });
});
