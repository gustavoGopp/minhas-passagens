import { describe, expect, it } from "vitest";
import { avisoDasPessoas, type PrecosDaPessoa } from "./aviso";

// Exemplos 4 e 6 dos 14 aprovados pelo dono em 27/12/2026.
const NB = "\u00a0";
const precos = (para: string, id: string, rota: string, cents: number): PrecosDaPessoa => {
  const [origin, destination] = rota.split(">");
  const date = "2027-02-12";
  return {
    para,
    rota: { id, origin, destination, daRotina: false },
    items: [
      {
        date,
        signals: ["at_target"],
        offer: {
          date,
          time: "09:40",
          origin,
          destination,
          airline: "G3",
          flightNumber: "G3 1000",
          priceCents: cents,
          currency: "BRL",
          transfers: 0,
          durationMin: null,
          foundAt: null,
        },
      },
    ],
  };
};

describe("aviso das outras pessoas", () => {
  it("exemplo 4: começa pelo nome, com a rota por extenso e o preço", () => {
    const a = avisoDasPessoas([precos("Mãe", "m1", "SDU>SSA", 43000)]);
    expect(a.title).toBe(`Mãe: Rio → Salvador por R$${NB}430`);
    expect(a.path).toBe("/app/pessoas/m1");
    expect(a.buyPath).toMatch(/^\/app\/comprar\?/);
    expect(a.botoes).toEqual([]);
  });

  it("exemplo 6: vários viram uma mensagem só, com o nome em cada preço", () => {
    const a = avisoDasPessoas([
      precos("Mãe", "m1", "SDU>SSA", 43000),
      precos("Pedro", "m2", "CGH>SDU", 21000),
      precos("Mãe", "m3", "SSA>SDU", 44000),
    ]);
    expect(a.title).toBe(`3 preços para Pedro e Mãe, a partir de R$${NB}210`);
    expect(a.body.split("\n").filter((l) => l.includes("→"))).toEqual([
      "Pedro: São Paulo → Rio",
      "Mãe: Rio → Salvador",
      "Mãe: Salvador → Rio",
    ]);
    expect(a.path).toBe("/app/pessoas");
    expect(a.botoes).toEqual([{ rotulo: "Ver todos", href: "/app/pessoas" }]);
  });
});
