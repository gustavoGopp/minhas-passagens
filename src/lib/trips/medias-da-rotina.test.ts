import { describe, expect, it } from "vitest";
import type { RouteLine } from "./reports";
import { mediasDaRotina } from "./medias-da-rotina";

const r = (route: string, legs: number, avgCents: number, onibus?: true): RouteLine => ({
  route,
  legs,
  avgCents,
  ...(onibus && { onibus }),
});

describe("preço médio da ida e da volta", () => {
  it("junta os aeroportos da mesma cidade, pesando pelos trechos", () => {
    const rotas = [
      r("SDU→CGH", 3, 20000),
      r("GIG→GRU", 1, 40000),
      r("CGH→SDU", 1, 30000),
      r("SDU→CGH", 9, 9000, true),
      r("SDU→SSA", 1, 90000),
    ];
    expect(mediasDaRotina(rotas, "Rio de Janeiro")).toEqual([
      { nome: "Preço médio da ida", cents: 25000, apoio: "4 voos" },
      { nome: "Preço médio da volta", cents: 30000, apoio: "1 voo" },
    ]);
  });
  it("sem cidade de casa ou sem voo de casa, não há média", () => {
    expect(mediasDaRotina([r("SDU→CGH", 3, 20000)], null)).toEqual([]);
    expect(mediasDaRotina([r("BSB→CGH", 3, 20000)], "Rio de Janeiro")).toEqual([]);
  });
});
