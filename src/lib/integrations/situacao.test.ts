import { describe, expect, it } from "vitest";
import { PROVIDER_INFO } from "./providers";
import { CHAVES_OPCIONAIS, CHAVES_PRINCIPAIS, situacaoDaChave, situacaoDoGmail } from "./situacao";

// Integrações no visual A3: cada chave e o Gmail com a situação em palavras (o
// ícone vem do tipo), sem amarelo e sem jargão.

describe("situacaoDaChave", () => {
  it("ligada, com o final da chave", () => {
    expect(situacaoDaChave({ status: "active", key_hint: "••••FIC1" })).toEqual({
      tipo: "ligada",
      texto: "Ligada, final FIC1",
    });
  });

  it("guardada mas sem validar", () => {
    expect(situacaoDaChave({ status: "invalid", key_hint: "••••FIC2" })).toEqual({
      tipo: "validar",
      texto: "Precisa validar, final FIC2",
    });
  });

  it("chave curta demais para mostrar o final; nenhuma chave", () => {
    expect(situacaoDaChave({ status: "active", key_hint: "••••" }).texto).toBe("Ligada");
    expect(situacaoDaChave({ status: "active", key_hint: "…FIC" }).texto).toBe("Ligada, final FIC");
    expect(situacaoDaChave(null)).toEqual({ tipo: "nenhuma", texto: "Não configurada" });
  });
});

describe("situacaoDoGmail", () => {
  it("conectado, expirado ou não conectado", () => {
    expect(situacaoDoGmail({ status: "active" })).toEqual({ tipo: "ligada", texto: "Conectado" });
    expect(situacaoDoGmail({ status: "expired" })).toEqual({
      tipo: "validar",
      texto: "Acesso expirado",
    });
    expect(situacaoDoGmail(null)).toEqual({ tipo: "nenhuma", texto: "Não conectado" });
  });
});

describe("ordem e textos das chaves", () => {
  it("as do dia a dia primeiro; SerpApi e Duffel recolhidas como opcionais", () => {
    expect(CHAVES_PRINCIPAIS).toEqual(["travelpayouts", "anthropic", "resend"]);
    expect(CHAVES_OPCIONAIS).toEqual(["serpapi", "duffel"]);
  });

  it("cada chave tem um nome em palavras simples e o nome do serviço", () => {
    expect(PROVIDER_INFO.travelpayouts).toMatchObject({
      titulo: "Fonte de preços",
      name: "Travelpayouts",
    });
    expect(PROVIDER_INFO.anthropic.titulo).toBe("Leitura com IA");
    expect(PROVIDER_INFO.resend.titulo).toBe("Avisos por e-mail");
  });

  it("sem jargão nos textos de ajuda", () => {
    for (const info of Object.values(PROVIDER_INFO)) {
      expect(`${info.purpose} ${info.help}`).not.toMatch(/token|req\/|OAuth/i);
    }
  });
});
