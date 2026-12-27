import "server-only";
import webpush from "web-push";
import type { Botao } from "./events";
import { endpointDePushConhecido } from "./push-endpoint";

export async function sendTelegram(
  token: string,
  chatId: number | string,
  text: string,
): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    // Rede fora ou tempo esgotado: o aviso é tentado de novo depois.
    return false;
  }
}

export interface PushSub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Envia push; devolve "gone" quando a inscrição expirou (404/410) e deve ser apagada. */
export async function sendPush(
  vapid: { publicKey: string; privateKey: string; subject: string },
  sub: PushSub,
  payload: { title: string; body: string; url: string; botoes?: Botao[] },
): Promise<"ok" | "gone" | "error"> {
  // Inscrição gravada antes da conferência (B3): não sai nada para endereço desconhecido.
  if (!endpointDePushConhecido(sub.endpoint)) return "error";
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      // Celular desligado a noite toda: nenhum outro canal cobre, então o serviço guarda um dia.
      { vapidDetails: vapid, TTL: 24 * 3600, timeout: 10_000 },
    );
    return "ok";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    return status === 404 || status === 410 ? "gone" : "error";
  }
}

/** E-mail via Resend (opcional: só se RESEND_API_KEY existir). */
export { sendEmail, sendEmailDetailed, type EmailResult } from "./email";
