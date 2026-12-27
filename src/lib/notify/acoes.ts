import "server-only";
import { getDecryptedKey } from "@/lib/integrations/repo";
import { channelsFor, deliver, loadChannelConfig } from "@/lib/notify/dispatch";
import { anotarAviso } from "@/lib/notify/registro";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { exigir } from "@/lib/supabase/exigir";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

// Ações de aviso que precisam do servidor: o vínculo do Telegram só é criado pelo
// servidor (docs/regras-de-acesso.md) e o teste de envio lê dados de entrega.
// Cada função recebe o id da pessoa da sessão e sempre filtra por ele.

/** Guarda o código de vínculo do Telegram da pessoa (válido até `expira`). */
export async function guardarCodigoTelegram(userId: string, codigo: string, expira: string) {
  exigir(
    await createSupabaseAdminClient().from("telegram_links").upsert({
      user_id: userId,
      link_token: codigo,
      token_expires_at: expira,
      updated_at: new Date().toISOString(),
    }),
    "Falha ao gerar o link do Telegram",
  );
}

/** Testes de envio por dia e por conta (B5): cada um pode gastar um e-mail da cota do app. */
export const TESTES_POR_DIA = 5;

/**
 * Reserva um dos testes do dia (horário de Brasília) antes do envio. A chave única
 * (pessoa, "teste:dia:n") faz dois pedidos simultâneos nunca ficarem com o mesmo n.
 * Devolve a chave reservada, ou null se a cota do dia acabou.
 */
async function reservarTeste(userId: string, titulo: string, agora: string) {
  const admin = createSupabaseAdminClient();
  const dia = utcToLocal(agora, DEFAULT_TZ).slice(0, 10);
  for (let tentativa = 0; tentativa <= TESTES_POR_DIA; tentativa++) {
    const feitos = await admin
      .from("notification_log")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .like("event_key", `teste:${dia}:%`);
    if (feitos.error) throw new Error(`notification_log: ${feitos.error.message}`);
    const n = (feitos.count ?? 0) + 1;
    if (n > TESTES_POR_DIA) return null;
    const key = `teste:${dia}:${n}`;
    const { error } = await admin.from("notification_log").insert({
      user_id: userId,
      event_key: key,
      title: titulo,
      channels: [],
      status: "sending",
      attempts: 1,
      last_attempt_at: agora,
      sent_at: agora,
    });
    if (!error) return key;
    // 23505: outro pedido ficou com este número; conta de novo.
    if (error.code !== "23505") throw new Error(`notification_log: ${error.message}`);
  }
  return null;
}

/** Manda um aviso de teste por todos os canais ligados da pessoa, até TESTES_POR_DIA por dia. */
export async function enviarTeste(
  userId: string,
  agora: string = new Date().toISOString(),
): Promise<string> {
  const admin = createSupabaseAdminClient();
  const [profile, link, subs] = await Promise.all([
    admin
      .from("profiles")
      .select("email, notify_telegram, notify_push, notify_email")
      .eq("id", userId)
      .single(),
    admin.from("telegram_links").select("chat_id").eq("user_id", userId).maybeSingle(),
    admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId),
  ]);
  const recipient = {
    userId,
    email: profile.data?.email ?? null,
    notifyTelegram: Boolean(profile.data?.notify_telegram),
    notifyPush: Boolean(profile.data?.notify_push),
    notifyEmail: Boolean(profile.data?.notify_email),
    telegramChatId: link.data?.chat_id ? Number(link.data.chat_id) : null,
    pushSubs: subs.data ?? [],
    resendKey: await getDecryptedKey(userId, "resend"),
  };
  const cfg = await loadChannelConfig();
  // Sem canal, nada sairia: o teste não gasta a cota do dia.
  if (!channelsFor(recipient, cfg).length)
    return "Nenhum canal configurado. Ative um canal acima e salve.";

  const titulo = "Teste do Minhas Passagens";
  const key = await reservarTeste(userId, titulo, agora);
  if (!key)
    return `Você chegou ao limite de ${TESTES_POR_DIA} testes por dia. Tente de novo amanhã.`;
  const evento = {
    key,
    title: titulo,
    body: "Se você recebeu isto, os avisos estão funcionando.",
    path: "/app",
    urgent: true,
  };
  const {
    ok: channels,
    attempted,
    errors,
  } = await deliver(recipient, evento, cfg, { todos: true });
  await anotarAviso(
    admin,
    userId,
    evento,
    channels.length
      ? { status: "sent", channels }
      : { status: "failed", error: (errors.join("; ") || "falha no envio").slice(0, 300) },
    1,
    agora,
  );
  return channels.length
    ? `Enviado por: ${channels.join(", ")}.`
    : `Falhou em: ${attempted.join(", ")}. Confira as chaves e tente de novo.`;
}
