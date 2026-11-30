import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { envOpcional } from "@/lib/env";
import { sendTelegram } from "@/lib/notify/channels";
import { getConfig, safeEqual } from "@/lib/notify/config";
import { registrarFalha } from "@/lib/falhas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Só o que o webhook usa de uma atualização do Telegram; o resto é descartado. */
const atualizacaoSchema = z.object({
  message: z
    .object({
      chat: z.object({ id: z.number().optional() }).optional(),
      text: z.string().optional(),
    })
    .optional(),
});

/** Recebe mensagens do bot. "/start <token>" vincula o chat à conta; "/parar" desvincula. */
export async function POST(request: NextRequest) {
  const cfg = await getConfig(["telegram_webhook_secret", "telegram_bot_token"]);
  const header = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!cfg.telegram_webhook_secret || !safeEqual(header, cfg.telegram_webhook_secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const token = envOpcional().TELEGRAM_BOT_TOKEN ?? cfg.telegram_bot_token;
  // Corpo fora do formato esperado é tratado como mensagem vazia (responde ok e ignora).
  const lido = atualizacaoSchema.safeParse(await request.json().catch(() => null));
  const update = lido.success ? lido.data : null;
  const chatId = update?.message?.chat?.id;
  const text = update?.message?.text?.trim() ?? "";
  if (!chatId || !token) return NextResponse.json({ ok: true });

  const admin = createSupabaseAdminClient();
  const start = /^\/start\s+([A-Za-z0-9_-]{16,64})$/.exec(text);
  if (start) {
    const { data } = await admin
      .from("telegram_links")
      .select("user_id, token_expires_at")
      .eq("link_token", start[1])
      .maybeSingle();
    if (
      !data ||
      (data.token_expires_at && Date.parse(data.token_expires_at as string) < Date.now())
    ) {
      await sendTelegram(
        token,
        chatId,
        "Link expirado. Gere um novo em Minhas Passagens → Mais → Notificações.",
      );
      return NextResponse.json({ ok: true });
    }
    const vinculo = await admin
      .from("telegram_links")
      .update({
        chat_id: chatId,
        linked_at: new Date().toISOString(),
        link_token: null,
        token_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", data.user_id);
    if (vinculo.error) {
      await registrarFalha("telegram:vincular", vinculo.error);
      await sendTelegram(
        token,
        chatId,
        "Não consegui conectar agora. Tente de novo daqui a pouco.",
      );
      return NextResponse.json({ ok: true });
    }
    await sendTelegram(
      token,
      chatId,
      "Pronto! Você vai receber aqui os avisos de check-in, conflitos e créditos. Para parar, envie /parar.",
    );
    return NextResponse.json({ ok: true });
  }
  if (text === "/parar") {
    const parar = await admin
      .from("telegram_links")
      .update({ chat_id: null, linked_at: null })
      .eq("chat_id", chatId);
    if (parar.error) {
      await registrarFalha("telegram:parar", parar.error);
      await sendTelegram(
        token,
        chatId,
        "Não consegui desligar agora. Tente de novo daqui a pouco.",
      );
      return NextResponse.json({ ok: true });
    }
    await sendTelegram(token, chatId, "Avisos desligados neste chat.");
    return NextResponse.json({ ok: true });
  }
  await sendTelegram(
    token,
    chatId,
    "Para conectar, use o botão em Minhas Passagens → Mais → Notificações.",
  );
  return NextResponse.json({ ok: true });
}
