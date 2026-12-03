import { describe, expect, it } from "vitest";
import { canaisDaTela, type EntradaDosCanais } from "./canais";

/** Tudo pronto e tudo ligado; cada exemplo tira uma peça. */
const pronto: EntradaDosCanais = {
  prefs: { telegram: true, push: true, email: true },
  telegramToken: true,
  telegramLigado: true,
  vapid: true,
  aparelhos: 1,
  email: true,
  chaveEmail: true,
};

describe("canais da tela de Notificações (mesma regra do envio)", () => {
  it("com tudo pronto, os três canais entregam", () => {
    expect(canaisDaTela(pronto)).toEqual({
      telegram: { pode: true },
      push: { pode: true },
      email: { pode: true },
      nenhum: false,
    });
  });

  it("Telegram sem bot na instalação não entrega", () => {
    expect(canaisDaTela({ ...pronto, telegramToken: false }).telegram).toEqual({
      pode: false,
      falta: "sem-bot",
    });
  });

  it("Telegram com bot, mas sem conexão da pessoa, não entrega", () => {
    expect(canaisDaTela({ ...pronto, telegramLigado: false }).telegram).toEqual({
      pode: false,
      falta: "sem-conexao",
    });
  });

  it("celular sem a chave de push da instalação não entrega", () => {
    expect(canaisDaTela({ ...pronto, vapid: false }).push).toEqual({
      pode: false,
      falta: "sem-vapid",
    });
  });

  it("celular sem nenhum aparelho ligado não entrega", () => {
    expect(canaisDaTela({ ...pronto, aparelhos: 0 }).push).toEqual({
      pode: false,
      falta: "sem-aparelho",
    });
  });

  it("e-mail sem chave não entrega", () => {
    expect(canaisDaTela({ ...pronto, chaveEmail: false }).email).toEqual({
      pode: false,
      falta: "sem-chave",
    });
  });

  it("e-mail com chave, mas sem o e-mail da conta, não entrega", () => {
    expect(canaisDaTela({ ...pronto, email: false }).email).toEqual({
      pode: false,
      falta: "sem-email",
    });
  });

  it("a preferência desligada não impede o canal de poder entregar", () => {
    const c = canaisDaTela({ ...pronto, prefs: { telegram: false, push: true, email: true } });
    expect(c.telegram).toEqual({ pode: true });
    expect(c.nenhum).toBe(false);
  });

  it("nenhum aviso chega quando os canais prontos estão desligados", () => {
    const c = canaisDaTela({
      ...pronto,
      prefs: { telegram: false, push: false, email: true },
      chaveEmail: false,
    });
    expect(c.nenhum).toBe(true);
  });

  it("nenhum aviso chega quando nada está pronto, mesmo com tudo marcado", () => {
    const c = canaisDaTela({
      ...pronto,
      telegramToken: false,
      vapid: false,
      chaveEmail: false,
    });
    expect(c).toEqual({
      telegram: { pode: false, falta: "sem-bot" },
      push: { pode: false, falta: "sem-vapid" },
      email: { pode: false, falta: "sem-chave" },
      nenhum: true,
    });
  });
});
