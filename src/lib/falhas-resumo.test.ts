import { describe, expect, it } from "vitest";
import { origemValida, textoDaFalha } from "./falhas-resumo";

describe("texto da falha guardado no registro", () => {
  it("usa a mensagem do erro, sem quebras de linha", () => {
    expect(textoDaFalha(new Error("Falha ao salvar:\n  permission denied"))).toBe(
      "Falha ao salvar: permission denied",
    );
  });

  it("aceita texto solto e objeto com message; o resto vira 'erro sem mensagem'", () => {
    expect(textoDaFalha("tempo esgotado")).toBe("tempo esgotado");
    expect(textoDaFalha({ message: "do supabase" })).toBe("do supabase");
    expect(textoDaFalha(null)).toBe("erro sem mensagem");
    expect(textoDaFalha(new Error(""))).toBe("erro sem mensagem");
  });

  it("guarda o código de erro do Next (digest) quando a mensagem foi escondida", () => {
    const e = Object.assign(new Error("An error occurred in the Server Components render."), {
      digest: "123456",
    });
    expect(textoDaFalha(e)).toBe(
      "An error occurred in the Server Components render. (digest 123456)",
    );
  });

  it("esconde e-mails e corta em 500 caracteres", () => {
    expect(textoDaFalha(new Error("duplicate key (email)=(fulano.tal@example.com)"))).toBe(
      "duplicate key (email)=(f***@example.com)",
    );
    const longo = textoDaFalha(new Error("x".repeat(800)));
    expect(longo).toHaveLength(500);
    expect(longo.endsWith("…")).toBe(true);
  });

  it("origem curta e sem espaços estranhos", () => {
    expect(origemValida("  agendador:precos ")).toBe("agendador:precos");
    expect(origemValida("")).toBe("desconhecida");
    expect(origemValida("a".repeat(200))).toHaveLength(120);
  });
});
