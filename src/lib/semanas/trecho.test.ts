import { describe, expect, it } from "vitest";
import {
  enderecoDoTrecho,
  historicoDoTrecho,
  lerTrecho,
  menorDeCadaDia,
  tetoEmPalavras,
} from "./trecho";

describe("endereço do trecho que falta", () => {
  it("vai e volta", () => {
    expect(enderecoDoTrecho("volta", "2027-01-14")).toBe("/app/trecho/volta-2027-01-14");
    expect(lerTrecho("volta-2027-01-14")).toEqual({ qual: "volta", dia: "2027-01-14" });
  });
  it("recusa o que não é um trecho", () => {
    for (const ruim of ["ida-2027-02-30", "ida", "x-2027-01-14", "ida-2027-01-14-1", ""])
      expect(lerTrecho(ruim)).toBeNull();
  });
});

describe("preço diante do teto", () => {
  const teto = { target_cents: 25000, margin_cents: 1000, margin_pct: null };
  it("dentro, perto e acima", () => {
    expect(tetoEmPalavras(24800, teto)).toEqual({ dentro: true, texto: "Dentro do teto" });
    expect(tetoEmPalavras(25000, teto)).toEqual({ dentro: true, texto: "Dentro do teto" });
    expect(tetoEmPalavras(26000, teto)).toEqual({ dentro: false, texto: "Perto do teto" });
    expect(tetoEmPalavras(26001, teto)).toBeNull();
  });
});

describe("como o preço andou", () => {
  it("o menor de cada dia, em ordem, no fuso da pessoa", () => {
    const p = (vistoEm: string, cents: number) => ({ vistoEm, cents });
    expect(
      historicoDoTrecho(
        [
          p("2026-12-26T10:00:00Z", 24800),
          p("2026-12-26T09:00:00Z", 30000),
          // 23h do dia 24 em São Paulo.
          p("2026-12-25T02:00:00Z", 29000),
        ],
        "America/Sao_Paulo",
      ),
    ).toEqual([
      { at: "2026-12-25T02:00:00Z", cents: 29000 },
      { at: "2026-12-26T10:00:00Z", cents: 24800 },
    ]);
  });
});

describe("também serve", () => {
  it("um preço por dia, o mais barato primeiro", () => {
    const p = (date: string, cents: number) => ({
      monitorId: "m",
      date,
      time: "19:00",
      cents,
      vistoEm: "2026-12-26T10:00:00Z",
    });
    const lista = [p("2027-01-14", 300), p("2027-01-15", 250), p("2027-01-14", 280)];
    expect(menorDeCadaDia(lista).map((x) => [x.date, x.cents])).toEqual([
      ["2027-01-15", 250],
      ["2027-01-14", 280],
    ]);
  });
});
