import { describe, expect, it } from "vitest";
import { quandoFoiAvisado, situacaoDoAviso } from "./situacao";

describe("situação de um aviso já enviado", () => {
  it("entregue diz por onde", () => {
    expect(situacaoDoAviso({ status: "sent", attempts: 1, channels: ["telegram"] })).toEqual({
      palavra: "Entregue pelo Telegram",
      tom: "ok",
    });
    expect(
      situacaoDoAviso({ status: "sent", attempts: 1, channels: ["telegram", "push", "email"] }),
    ).toEqual({ palavra: "Entregue pelo Telegram, no celular e por e-mail", tom: "ok" });
    expect(situacaoDoAviso({ status: "sent", attempts: 1, channels: ["push", "email"] })).toEqual({
      palavra: "Entregue no celular e por e-mail",
      tom: "ok",
    });
  });

  it("falha que ainda vai tentar de novo", () => {
    expect(situacaoDoAviso({ status: "failed", attempts: 2, channels: [] })).toEqual({
      palavra: "Falhou, o app tenta de novo (2ª tentativa)",
      tom: "pendente",
    });
  });

  // PR 7 do plano de 02/12 (M5): o aviso é anotado como "enviando" antes de sair.
  it("enviando: saiu, mas o resultado não foi anotado", () => {
    expect(situacaoDoAviso({ status: "sending", attempts: 1, channels: [] })).toEqual({
      palavra: "Envio não confirmado",
      tom: "pendente",
    });
  });

  it("falha final, depois de todas as tentativas", () => {
    expect(situacaoDoAviso({ status: "failed", attempts: 6, channels: [] })).toEqual({
      palavra: "Não entregue depois de 6 tentativas",
      tom: "problema",
    });
  });
});

describe("quando foi avisado, no horário de Brasília", () => {
  it("data e hora curtas", () => {
    expect(quandoFoiAvisado("2026-12-02T10:30:00.000Z")).toBe("02/12/2026 às 07:30");
  });
});
