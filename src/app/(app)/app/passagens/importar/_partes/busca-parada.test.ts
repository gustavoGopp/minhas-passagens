import { describe, expect, it } from "vitest";
import { motivoDaBuscaParada } from "./busca-parada";

// O texto do teto vem de src/lib/extract/consumo.ts (só do servidor); aqui, um igual.
const TETO = "Teto diário de 30 leituras com IA atingido. Continua amanhã.";
const GMAIL =
  "A última busca parou porque o Gmail não respondeu. Toque em “Procurar passagens no meu Gmail” para tentar de novo.";

describe("busca no Gmail que parou, como aparece na tela (G2)", () => {
  it.each([
    "invalid_grant: Token has been expired or revoked.",
    "Cliente OAuth do Google não configurado.",
    "Gmail não conectado.",
    "fetch failed",
    null,
  ])("erro técnico vira a frase com o que fazer: %s", (bruto) => {
    expect(motivoDaBuscaParada(bruto, TETO)).toBe(GMAIL);
  });

  it.each([
    "Sua chave da Anthropic foi recusada. Atualize em Integrações.",
    "Sem créditos na sua conta da Anthropic.",
    "Falta a chave da Anthropic em Integrações.",
  ])("problema com a chave da Anthropic aparece como é: %s", (bruto) => {
    expect(motivoDaBuscaParada(bruto, TETO)).toBe(`A última busca parou: ${bruto}`);
  });

  it("o teto diário de leituras continua dito como é", () => {
    expect(motivoDaBuscaParada(TETO, TETO)).toBe(`A última busca parou: ${TETO}`);
  });
});
