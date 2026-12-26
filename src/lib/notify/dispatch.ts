import "server-only";
import { envOpcional } from "@/lib/env";
import { registrarFalha } from "@/lib/falhas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendEmailDetailed, sendPush, sendTelegram, type PushSub } from "./channels";
import { getConfig } from "./config";
import { availableChannels, emOrdem, type Channel, type DeliveryResult } from "./delivery";
import { botoesDoAviso, corpoDoCelular, eventText, type NotifyEvent } from "./events";

/** O Android mostra no máximo dois. */
const BOTOES_NO_CELULAR = 2;

export interface Recipient {
  userId: string;
  email: string | null;
  notifyTelegram: boolean;
  notifyPush: boolean;
  notifyEmail: boolean;
  telegramChatId: number | null;
  pushSubs: PushSub[];
  /** Chave Resend do próprio usuário (Integrações), se houver. */
  resendKey?: string | null;
}

export async function loadChannelConfig() {
  const cfg = await getConfig([
    "telegram_bot_token",
    "vapid_public_key",
    "vapid_private_key",
    "app_url",
  ]);
  const env = envOpcional();
  const telegramToken = env.TELEGRAM_BOT_TOKEN ?? cfg.telegram_bot_token ?? null;
  const vapid =
    cfg.vapid_public_key && cfg.vapid_private_key
      ? {
          publicKey: cfg.vapid_public_key,
          privateKey: cfg.vapid_private_key,
          subject: env.VAPID_SUBJECT ?? "mailto:avisos@minhas-passagens.app",
        }
      : null;
  return {
    telegramToken,
    vapid,
    appUrl: (cfg.app_url ?? env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, ""),
  };
}

export type ChannelConfig = Awaited<ReturnType<typeof loadChannelConfig>>;

/** Canais que dá para tentar para este destinatário. */
export function channelsFor(r: Recipient, cfg: ChannelConfig): Channel[] {
  return availableChannels({
    notifyTelegram: r.notifyTelegram,
    telegramChatId: r.telegramChatId,
    telegramToken: cfg.telegramToken,
    notifyPush: r.notifyPush,
    pushSubs: r.pushSubs.length,
    vapid: Boolean(cfg.vapid),
    notifyEmail: r.notifyEmail,
    email: r.email,
    emailKey: Boolean(r.resendKey || envOpcional().RESEND_API_KEY),
  });
}

/**
 * Entrega um aviso por um lugar só: o celular e, se ele falhar, o Telegram e o e-mail
 * (decisão do dono de 26/12/2026). `todos`: tenta cada canal, para o "Enviar teste".
 * A falha de um canal não impede os outros nem derruba o agendador.
 */
export async function deliver(
  r: Recipient,
  e: NotifyEvent,
  cfg: ChannelConfig,
  { todos = false }: { todos?: boolean } = {},
): Promise<DeliveryResult> {
  const result: DeliveryResult = { ok: [], attempted: [], errors: [] };
  const botoes = botoesDoAviso(e, cfg.appUrl);
  const link = cfg.appUrl ? `${cfg.appUrl}${e.path}` : e.path;

  for (const channel of emOrdem(channelsFor(r, cfg))) {
    if (!todos && result.ok.length) break;
    result.attempted.push(channel);
    try {
      if (channel === "telegram") {
        const sent = await sendTelegram(
          cfg.telegramToken!,
          r.telegramChatId!,
          `${e.title}\n${eventText(e.body, botoes, link)}`,
        );
        if (sent) result.ok.push("telegram");
        else result.errors.push("telegram: falhou");
      } else if (channel === "push") {
        const admin = createSupabaseAdminClient();
        let any = false;
        for (const sub of r.pushSubs) {
          const res = await sendPush(cfg.vapid!, sub, {
            title: e.title,
            body: corpoDoCelular(e.body),
            url: e.path,
            botoes: botoes.slice(0, BOTOES_NO_CELULAR),
          });
          if (res === "ok") any = true;
          if (res === "gone") {
            // Aparelho que desinstalou o app: a inscrição sai.
            const fora = await admin.from("push_subscriptions").delete().eq("id", sub.id);
            if (fora.error) await registrarFalha("avisos:push", fora.error);
          }
        }
        if (any) result.ok.push("push");
        else result.errors.push("push: falhou");
      } else {
        const res = await sendEmailDetailed(
          r.email!,
          e.title,
          eventText(e.body, botoes, link),
          r.resendKey,
        );
        if (res.ok) result.ok.push("email");
        else result.errors.push(`email: ${res.reason}`);
      }
    } catch (err) {
      result.errors.push(`${channel}: ${(err as Error).name || "erro"}`);
    }
  }
  return result;
}
