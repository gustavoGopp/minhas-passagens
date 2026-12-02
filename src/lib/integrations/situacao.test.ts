import { describe, expect, it } from "vitest";
import { situacaoDaChave, situacaoDoGmail } from "./situacao";

describe("situação de uma chave, com palavra (o ícone vem do tom)", () => {
  it("sem chave", () => {
    expect(situacaoDaChave(null)).toEqual({ palavra: "Não cadastrada", tom: "neutro" });
  });
  it("chave aceita mostra o fim dela", () => {
    expect(situacaoDaChave({ status: "active", key_hint: "…FIC" })).toEqual({
      palavra: "Ativa, termina em …FIC",
      tom: "ok",
    });
  });
  it("chave recusada diz o que fazer", () => {
    expect(situacaoDaChave({ status: "invalid", key_hint: "…FIC" })).toEqual({
      palavra: "Não funcionou, cadastre outra (…FIC)",
      tom: "problema",
    });
  });
});

describe("situação do Gmail", () => {
  it("não conectado, conectado e expirado", () => {
    expect(situacaoDoGmail(null)).toEqual({ palavra: "Não conectado", tom: "neutro" });
    expect(situacaoDoGmail({ status: "active" })).toEqual({ palavra: "Conectado", tom: "ok" });
    expect(situacaoDoGmail({ status: "expired" })).toEqual({
      palavra: "Acesso expirado, conecte de novo",
      tom: "problema",
    });
  });
});
