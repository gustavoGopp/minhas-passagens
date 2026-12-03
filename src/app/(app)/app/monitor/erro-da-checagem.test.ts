import { describe, expect, it } from "vitest";
import { erroDaChecagem } from "./erro-da-checagem";

// As duas primeiras frases são as da auditoria de telas (item G2), com o "ok" do dono em 03/12.
// A terceira cobre um erro que a auditoria não viu.
const CHAVE = "A fonte de preços recusou a chave. Cadastre outra em Integrações.";
const FORA = "A fonte de preços não respondeu. O app tenta de novo na próxima checagem.";
const REGRA = "O app não entendeu as datas deste monitor. Abra Editar e salve de novo.";

describe("erro da checagem como aparece na tela (G2)", () => {
  it("sem erro, nada", () => {
    expect(erroDaChecagem(null)).toBeNull();
    expect(erroDaChecagem("")).toBeNull();
  });

  it.each([
    "Travelpayouts HTTP 401: Unauthorized",
    "Travelpayouts respondeu 403",
    "O provedor recusou a chave. Confira em Mais → Integrações.",
    "Falha na consulta: Token inválido",
  ])("chave recusada: %s", (bruto) => {
    expect(erroDaChecagem(bruto)).toBe(CHAVE);
  });

  it.each([
    "Falha na consulta: fetch failed",
    "Falha na consulta: The operation was aborted due to timeout",
    "Falha na consulta: Travelpayouts respondeu 500",
    "Falha na consulta: Travelpayouts: resposta fora do formato",
    "Falha ao registrar a checagem: duplicate key value violates unique constraint",
    'new row violates row-level security policy for table "price_checks"',
    "Todas as consultas falharam.",
  ])("fonte fora do ar ou falha do servidor: %s", (bruto) => {
    expect(erroDaChecagem(bruto)).toBe(FORA);
  });

  it("regra do monitor fora do formato: o que fazer, sem o número interno", () => {
    expect(
      erroDaChecagem(
        "Falha na consulta: Regra do monitor 3f1c2a4e-0000-4000-8000-000000000000 fora do formato (slots)",
      ),
    ).toBe(REGRA);
  });

  it("monitor de outra pessoa ou apagado: a frase de sempre", () => {
    expect(erroDaChecagem("Monitor não encontrado.")).toBe("Monitor não encontrado.");
  });

  it("falta de chave continua dizendo onde cadastrar", () => {
    expect(erroDaChecagem("Configure a chave do provedor em Mais → Integrações.")).toBe(
      "Configure a chave do provedor em Mais → Integrações.",
    );
  });
});
