import { describe, expect, it } from "vitest";
import { apoioDoMes, foraDaSoma, nomeDoMes, resumoDoAno, rotaLegivel, vezes } from "./gastos";

// Intl usa espaço sem quebra depois de "R$".
const r = (s: string) => `R$ ${s}`;
const mes = (month: string, cents: number, refundsCents = 0, miles = 0) => ({
  month,
  cents,
  refundsCents,
  creditCents: 0,
  netCents: cents - refundsCents,
  miles,
  semValor: 0,
});

describe("nome do mês", () => {
  it("por extenso, com o ano", () => {
    expect(nomeDoMes("2026-11")).toBe("Novembro de 2026");
    expect(nomeDoMes("2027-01")).toBe("Janeiro de 2027");
  });
});

describe("resumo do ano (bloco principal)", () => {
  const meses = [mes("2026-11", 120000, 20000, 5000), mes("2026-03", 30000), mes("2025-12", 99900)];

  it("soma só os meses do ano pedido", () => {
    expect(resumoDoAno(meses, "2026")).toEqual({
      ano: "2026",
      liquidoCents: 130000,
      apoio: `Pago ${r("1.500,00")}, menos ${r("200,00")} de reembolso. E 5.000 milhas.`,
      semValor: 0,
    });
  });

  it("sem reembolso nem milhas, a linha de apoio só diz o pago", () => {
    expect(resumoDoAno(meses, "2025")?.apoio).toBe(`Pago ${r("999,00")}.`);
  });

  it("ano sem compra: nada", () => {
    expect(resumoDoAno(meses, "2024")).toBeNull();
  });
});

describe("linha de apoio de cada mês", () => {
  it("só aparece quando há reembolso ou milhas", () => {
    expect(apoioDoMes(mes("2026-03", 30000))).toBe("");
    expect(apoioDoMes(mes("2026-11", 120000, 20000))).toBe(
      `Pago ${r("1.200,00")}, menos ${r("200,00")} de reembolso.`,
    );
    expect(apoioDoMes(mes("2026-10", 4500, 0, 10000))).toBe(`Pago ${r("45,00")}. E 10.000 milhas.`);
  });
});

describe("textos curtos", () => {
  it("rota com o caractere → entre espaços", () => {
    expect(rotaLegivel("SDU→CGH")).toBe("SDU → CGH");
  });

  it("contagem no singular e no plural", () => {
    expect(vezes(1, "passagem", "passagens")).toBe("1 passagem");
    expect(vezes(3, "trecho", "trechos")).toBe("3 trechos");
  });

  it("passagens em outra moeda ficam fora da soma, ditas em palavras", () => {
    expect(foraDaSoma([])).toBe("");
    expect(foraDaSoma([{ currency: "USD", cents: 50000, count: 1 }])).toBe(
      "Fora da soma: 1 passagem em outra moeda (USD 500,00). Os valores abaixo são só em reais.",
    );
    expect(
      foraDaSoma([
        { currency: "EUR", cents: 10000, count: 1 },
        { currency: "USD", cents: 50000, count: 2 },
      ]),
    ).toBe(
      "Fora da soma: 3 passagens em outra moeda (EUR 100,00; USD 500,00). Os valores abaixo são só em reais.",
    );
  });
});
