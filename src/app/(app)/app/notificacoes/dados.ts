import "server-only";
import { envOpcional } from "@/lib/env";
import { loadChannelConfig } from "@/lib/notify/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { exigir } from "@/lib/supabase/exigir";
import { canaisDaTela } from "./canais";

/** O que a pessoa escolheu e o que cada canal pode entregar: em Notificações e em Mais. */
export async function carregarCanais(userId: string) {
  const supabase = await createSupabaseServerClient();
  const [perfil, telegram, chave, envio, celulares] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "email, notify_telegram, notify_push, notify_email, quiet_hours_start, quiet_hours_end",
      )
      .eq("id", userId)
      .single(),
    supabase.from("telegram_links").select("chat_id").eq("user_id", userId).maybeSingle(),
    supabase
      .from("user_integrations")
      .select("provider")
      .eq("user_id", userId)
      .eq("provider", "resend")
      .maybeSingle(),
    // A mesma configuração que o envio usa; daqui só sai se cada peça existe.
    loadChannelConfig(),
    supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
  ]);
  // Falha de leitura não pode parecer "nenhum canal ligado".
  const profile = exigir(perfil, "Falha ao ler as preferências de aviso");
  const link = exigir(telegram, "Falha ao ler o Telegram");
  const resend = exigir(chave, "Falha ao ler a chave de e-mail");
  exigir(celulares, "Falha ao ler os aparelhos");
  const emailPronto = Boolean(envOpcional().RESEND_API_KEY) || Boolean(resend);
  const ligado = Boolean(link?.chat_id);
  const prefs = {
    telegram: profile?.notify_telegram ?? true,
    push: profile?.notify_push ?? true,
    email: profile?.notify_email ?? false,
  };
  const canais = canaisDaTela({
    prefs,
    telegramToken: Boolean(envio.telegramToken),
    telegramLigado: ligado,
    vapid: Boolean(envio.vapid),
    aparelhos: celulares.count ?? 0,
    email: Boolean(profile?.email),
    chaveEmail: emailPronto,
  });
  return { profile, prefs, canais, ligado, emailPronto };
}
