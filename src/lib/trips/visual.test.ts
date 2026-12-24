import { describe, expect, it } from "vitest";
import { barras, numeroDoVoo } from "./visual";

describe("número do voo para ler", () => {
  it("separa a companhia do número", () => {
    expect(numeroDoVoo("G31234", "G3")).toBe("G3 1234");
    expect(numeroDoVoo("ad4512", "AD")).toBe("AD 4512");
    expect(numeroDoVoo("G3 1020", "G3")).toBe("G3 1020");
  });

  it("o que não começa com a companhia fica como foi escrito", () => {
    expect(numeroDoVoo("1234", "G3")).toBe("1234");
    expect(numeroDoVoo("LA3300", "G3")).toBe("LA3300");
    expect(numeroDoVoo(null, "G3")).toBeNull();
    expect(numeroDoVoo("", "G3")).toBeNull();
  });
});

describe("barras de Gastos", () => {
  it("o maior valor enche a linha; os outros, na proporção", () => {
    expect(barras([90000, 45000, 9000])).toEqual([100, 50, 10]);
  });

  it("mês em que o reembolso passou da compra fica sem barra", () => {
    expect(barras([30000, -20000, 0])).toEqual([100, 0, 0]);
  });

  it("com uma linha só, ou sem gasto, não há o que comparar", () => {
    expect(barras([90000])).toEqual([null]);
    expect(barras([])).toEqual([]);
    expect(barras([0, 0])).toEqual([null, null]);
  });
});
