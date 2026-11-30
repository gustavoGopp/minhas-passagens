import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseMoney } from "./money";

// P28: testes de propriedade. A tabela aprovada pelo dono (money.test.ts) continua
// sendo a regra; aqui a mesma regra é conferida com centenas de valores gerados.

const reais = (centavos: number, milhar: boolean) =>
  (centavos / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: milhar,
  });

// Até R$ 10 bilhões: acima disso o valor não cabe com folga em número seguro.
const centavos = fc.integer({ min: 0, max: 1_000_000_000_000 });

describe("leitura de valores: propriedades", () => {
  it("o valor escrito à brasileira (com ou sem milhar, com ou sem R$) é lido de volta igual", () => {
    fc.assert(
      fc.property(centavos, fc.boolean(), fc.boolean(), (c, milhar, simbolo) => {
        const texto = `${simbolo ? "R$ " : ""}${reais(c, milhar)}`;
        expect(parseMoney(texto)).toEqual({ ok: true, cents: c });
      }),
    );
  });

  // Achado do piloto de mutação: a tabela não tinha número de 4 ou mais dígitos sem
  // ponto nem vírgula ("1250"), e um defeito que o recusava passava sem ser notado.
  it("número inteiro sem separador vale reais inteiros (1250 é R$ 1.250,00)", () => {
    fc.assert(
      fc.property(fc.nat({ max: 9_999_999_999 }), fc.boolean(), (inteiro, simbolo) => {
        const texto = `${simbolo ? "R$" : ""}${inteiro}`;
        expect(parseMoney(texto)).toEqual({ ok: true, cents: inteiro * 100 });
      }),
    );
  });

  it("vírgula seguida de exatamente 3 dígitos é sempre recusada (ambíguo)", () => {
    fc.assert(
      fc.property(fc.nat({ max: 999_999 }), fc.integer({ min: 0, max: 999 }), (inteiro, tres) => {
        const texto = `${inteiro},${String(tres).padStart(3, "0")}`;
        expect(parseMoney(texto).ok).toBe(false);
      }),
    );
  });

  it("ponto com 1 ou 2 dígitos vale o mesmo que vírgula", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 99_999_999 }),
        fc.stringMatching(/^\d{1,2}$/),
        (inteiro, decimais) => {
          expect(parseMoney(`${inteiro}.${decimais}`)).toEqual(
            parseMoney(`${inteiro},${decimais}`),
          );
        },
      ),
    );
  });

  it("qualquer texto: ou é recusado, ou vira um número inteiro de centavos, nunca negativo", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.stringMatching(/^[R$ \d.,-]{0,16}$/)), (texto) => {
        const r = parseMoney(texto);
        if (r.ok && r.cents !== null) {
          expect(Number.isSafeInteger(r.cents)).toBe(true);
          expect(r.cents).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: 500 },
    );
  });
});
