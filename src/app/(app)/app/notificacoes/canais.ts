import { availableChannels, type Channel } from "@/lib/notify/delivery";

/** O que a tela de Notificações sabe de cada canal (só presença, nunca o valor de chaves). */
export interface EntradaDosCanais {
  /** Preferências salvas no perfil. */
  prefs: { telegram: boolean; push: boolean; email: boolean };
  telegramToken: boolean;
  telegramLigado: boolean;
  vapid: boolean;
  /** Aparelhos com notificação ligada, em qualquer navegador da pessoa. */
  aparelhos: number;
  email: boolean;
  chaveEmail: boolean;
}

export type Falta =
  "sem-bot" | "sem-conexao" | "sem-vapid" | "sem-aparelho" | "sem-chave" | "sem-email";

export interface Canal {
  pode: boolean;
  falta?: Falta;
}

function regra(e: EntradaDosCanais, prefs: EntradaDosCanais["prefs"]): Channel[] {
  return availableChannels({
    notifyTelegram: prefs.telegram,
    telegramChatId: e.telegramLigado ? 1 : null,
    telegramToken: e.telegramToken ? "sim" : null,
    notifyPush: prefs.push,
    pushSubs: e.aparelhos,
    vapid: e.vapid,
    notifyEmail: prefs.email,
    email: e.email ? "sim" : null,
    emailKey: e.chaveEmail,
  });
}

/**
 * Quais canais podem entregar, pela mesma regra do envio (`availableChannels`), e o
 * que falta nos que não podem (G3 da auditoria de telas). `nenhum`: com as
 * preferências salvas, nenhum aviso sai.
 */
export function canaisDaTela(e: EntradaDosCanais): {
  telegram: Canal;
  push: Canal;
  email: Canal;
  nenhum: boolean;
} {
  const podem = regra(e, { telegram: true, push: true, email: true });
  const canal = (c: Channel, falta: Falta): Canal =>
    podem.includes(c) ? { pode: true } : { pode: false, falta };
  return {
    telegram: canal("telegram", e.telegramToken ? "sem-conexao" : "sem-bot"),
    push: canal("push", e.vapid ? "sem-aparelho" : "sem-vapid"),
    email: canal("email", e.chaveEmail ? "sem-email" : "sem-chave"),
    nenhum: regra(e, e.prefs).length === 0,
  };
}
