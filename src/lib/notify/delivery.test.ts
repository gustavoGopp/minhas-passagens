import { describe, expect, it } from "vitest";
import {
  alertasCobertos,
  availableChannels,
  MAX_ATTEMPTS,
  outcomeOf,
  retryDecision,
  retryDelayMinutes,
  SENDING_RETRY_MINUTES,
} from "./delivery";

describe("outcomeOf", () => {
  it("enviado quando algum canal funcionou", () => {
    expect(
      outcomeOf({ ok: ["email"], attempted: ["push", "email"], errors: ["push: falhou"] }),
    ).toEqual({
      kind: "sent",
      channels: ["email"],
    });
  });

  it("sem canal configurado não conta como envio nem como falha", () => {
    expect(outcomeOf({ ok: [], attempted: [], errors: [] })).toEqual({ kind: "no_channel" });
  });

  it("falha quando todos os canais tentados falharam", () => {
    expect(outcomeOf({ ok: [], attempted: ["email"], errors: ["email: unavailable"] })).toEqual({
      kind: "failed",
      error: "email: unavailable",
    });
  });
});

describe("retryDecision", () => {
  const now = "2026-11-05T12:00:00.000Z";
  const minutesAgo = (m: number) => new Date(Date.parse(now) - m * 60_000).toISOString();

  it("primeira vez tenta; já enviado não repete", () => {
    expect(retryDecision(undefined, now)).toBe("attempt");
    expect(
      retryDecision({ status: "sent", attempts: 1, last_attempt_at: minutesAgo(1) }, now),
    ).toBe("done");
  });

  it("espera cresce: 5, 10, 20… minutos", () => {
    expect(retryDelayMinutes(1)).toBe(5);
    expect(retryDelayMinutes(2)).toBe(10);
    expect(retryDelayMinutes(3)).toBe(20);
    const failed = (attempts: number, ago: number) =>
      retryDecision({ status: "failed", attempts, last_attempt_at: minutesAgo(ago) }, now);
    expect(failed(1, 4)).toBe("wait");
    expect(failed(1, 5)).toBe("attempt");
    expect(failed(3, 19)).toBe("wait");
    expect(failed(3, 20)).toBe("attempt");
  });

  it("desiste depois do máximo de tentativas", () => {
    expect(
      retryDecision(
        { status: "failed", attempts: MAX_ATTEMPTS, last_attempt_at: minutesAgo(999) },
        now,
      ),
    ).toBe("gave_up");
  });
});

describe("availableChannels", () => {
  const base = {
    notifyTelegram: false,
    telegramChatId: null,
    telegramToken: null,
    notifyPush: false,
    pushSubs: 0,
    vapid: true,
    notifyEmail: false,
    email: "a@b.c",
    emailKey: true,
  };

  it("preferência ligada sem canal de fato não conta (push sem assinatura, Telegram sem chat)", () => {
    expect(availableChannels({ ...base, notifyPush: true, notifyTelegram: true })).toEqual([]);
  });

  it("e-mail precisa de chave do Resend", () => {
    expect(availableChannels({ ...base, notifyEmail: true })).toEqual(["email"]);
    expect(availableChannels({ ...base, notifyEmail: true, emailKey: false })).toEqual([]);
  });

  it("todos os canais configurados", () => {
    expect(
      availableChannels({
        ...base,
        notifyTelegram: true,
        telegramChatId: 1,
        telegramToken: "t",
        notifyPush: true,
        pushSubs: 2,
        notifyEmail: true,
      }),
    ).toEqual(["telegram", "push", "email"]);
  });
});

// PR 7 do plano de 02/12 (M5): o aviso é anotado como "enviando" antes de sair. Se a
// anotação do resultado falhar depois do envio, o ciclo seguinte (5 min) não reenvia.
describe("aviso anotado antes de sair", () => {
  const now = "2026-11-05T12:00:00.000Z";
  const minutesAgo = (m: number) => new Date(Date.parse(now) - m * 60_000).toISOString();
  const enviando = (attempts: number, min: number) =>
    ({ status: "sending", attempts, last_attempt_at: minutesAgo(min) }) as const;

  it("'enviando' não é reenviado no ciclo seguinte nem na espera curta das falhas", () => {
    expect(retryDecision(enviando(1, 5), now)).toBe("wait");
    expect(retryDecision(enviando(1, 30), now)).toBe("wait");
    expect(retryDecision(enviando(1, SENDING_RETRY_MINUTES - 1), now)).toBe("wait");
  });

  it("'enviando' parado há muito tempo (função cortada no meio) ganha nova tentativa", () => {
    expect(retryDecision(enviando(1, SENDING_RETRY_MINUTES), now)).toBe("attempt");
  });

  it("o total de tentativas continua limitado", () => {
    expect(retryDecision(enviando(MAX_ATTEMPTS, 600), now)).toBe("gave_up");
  });
});

// Revisão limpa do PR 112, achado 1: o registro "enviado" de um aviso de preço só vale
// para os alertas que existiam quando ele saiu. Alerta criado depois continua pendente.
describe("alertas cobertos por um aviso de preço já enviado", () => {
  const enviadoEm = "2026-11-05T12:00:00.000Z";
  const a = { id: "a", createdAt: "2026-11-05T09:00:00.000Z" };

  it("alerta criado antes do envio está coberto", () => {
    expect(alertasCobertos([a], enviadoEm)).toEqual(["a"]);
  });

  it("alerta criado no mesmo ciclo do envio, ou depois, não está coberto", () => {
    const noMesmoCiclo = { id: "c", createdAt: enviadoEm };
    const depois = { id: "d", createdAt: "2026-11-05T12:05:00.000Z" };
    expect(alertasCobertos([a, noMesmoCiclo, depois], enviadoEm)).toEqual(["a"]);
  });

  it("o primeiro alerta (o da chave do registro) sempre está coberto", () => {
    const primeiro = { id: "p", createdAt: "2026-11-05T12:00:30.000Z" };
    expect(alertasCobertos([primeiro, a], enviadoEm)).toEqual(["p", "a"]);
  });

  it("sem saber quando saiu, ou quando o alerta foi criado, vale a regra antiga: cobre", () => {
    expect(alertasCobertos([a, { id: "x", createdAt: "2027-01-01T00:00:00Z" }], null)).toEqual([
      "a",
      "x",
    ]);
    expect(alertasCobertos([a, { id: "s", createdAt: null }], enviadoEm)).toEqual(["a", "s"]);
  });
});
