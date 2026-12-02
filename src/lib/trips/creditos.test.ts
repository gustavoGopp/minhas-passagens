import { describe, expect, it } from "vitest";
import { descricaoDoCredito, proximoVencimento, saldoTotal, situacaoDoCredito } from "./creditos";
import type { CreditRow } from "./rules";

const r = (s: string) => `R$ ${s}`;
const hoje = "2026-12-02";
const credito = (c: Partial<CreditRow>): CreditRow => ({
  id: "c1",
  booking_id: null,
  kind: "credit",
  provider: "Azul",
  amount_cents: 50000,
  remaining_cents: null,
  currency: "BRL",
  issued_on: "2026-11-10",
  expires_on: null,
  notes: null,
  ...c,
});

describe("situação, sempre com palavra (o ícone vem do tom)", () => {
  it("reembolso já recebido é feito", () => {
    expect(situacaoDoCredito(credito({ kind: "refund" }), hoje)).toEqual({
      palavra: "Recebido",
      tom: "feito",
    });
  });

  it("crédito vencido, usado, perto de vencer e válido", () => {
    expect(situacaoDoCredito(credito({ expires_on: "2026-12-01" }), hoje)).toEqual({
      palavra: "Vencido",
      tom: "fim",
    });
    expect(situacaoDoCredito(credito({ remaining_cents: 0 }), hoje)).toEqual({
      palavra: "Usado",
      tom: "fim",
    });
    expect(situacaoDoCredito(credito({ expires_on: "2026-12-02" }), hoje)).toEqual({
      palavra: "Vence hoje",
      tom: "prazo",
    });
    expect(situacaoDoCredito(credito({ expires_on: "2026-12-03" }), hoje)).toEqual({
      palavra: "Vence amanhã",
      tom: "prazo",
    });
    expect(situacaoDoCredito(credito({ expires_on: "2026-12-31" }), hoje)).toEqual({
      palavra: "Vence em 29 dias",
      tom: "prazo",
    });
    expect(situacaoDoCredito(credito({ expires_on: "2027-01-02" }), hoje)).toEqual({
      palavra: "Vale até 02/01/2027",
      tom: "valido",
    });
    expect(situacaoDoCredito(credito({}), hoje)).toEqual({
      palavra: "Sem validade",
      tom: "valido",
    });
  });
});

describe("descrição, em uma linha de apoio", () => {
  it("crédito inteiro", () => {
    expect(descricaoDoCredito(credito({}))).toBe(
      `Crédito de ${r("500,00")}, emitido em 10/11/2026`,
    );
  });
  it("crédito em parte usado diz quanto era", () => {
    expect(descricaoDoCredito(credito({ remaining_cents: 30000 }))).toBe(
      `Crédito de ${r("500,00")}, emitido em 10/11/2026. Resta ${r("300,00")}`,
    );
  });
  it("reembolso diz quando chegou", () => {
    expect(descricaoDoCredito(credito({ kind: "refund", issued_on: "2026-11-20" }))).toBe(
      `Reembolso em dinheiro, recebido em 20/11/2026`,
    );
  });
});

describe("bloco principal: saldo para usar", () => {
  const lista = [
    credito({ id: "a", remaining_cents: 30000, expires_on: "2027-03-01" }),
    credito({ id: "b", provider: "Gol", amount_cents: 20000, expires_on: "2026-12-20" }),
    credito({ id: "c", amount_cents: 99900, expires_on: "2026-11-01" }), // vencido
    credito({ id: "d", kind: "refund", amount_cents: 70000 }),
    credito({ id: "e", currency: "USD", amount_cents: 10000 }), // outra moeda
  ];

  it("soma só créditos em reais, válidos e com saldo", () => {
    expect(saldoTotal(lista, hoje)).toEqual({ cents: 50000, quantos: 2 });
  });

  it("o próximo a vencer, para não esquecer", () => {
    expect(proximoVencimento(lista, hoje)).toBe(`O próximo vence em 18 dias: Gol, ${r("200,00")}.`);
    expect(proximoVencimento([credito({})], hoje)).toBeNull();
  });
});
