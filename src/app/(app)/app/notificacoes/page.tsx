import Link from "next/link";
import { Suspense } from "react";
import { acaoDeLinha, button, Estado, Marcar, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { envOpcional } from "@/lib/env";
import { getConfig } from "@/lib/notify/config";
import { quandoFoiAvisado, situacaoDoAviso } from "@/lib/notify/situacao";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { savePrefsAction, telegramUnlinkAction } from "./actions";
import { PushToggle } from "./push-toggle";
import { TelegramConnect } from "./telegram-connect";
import { TestButton } from "./test-button";

export const metadata = { title: "Notificações" };

/**
 * Notificações (visual A3, docs/DESIGN.md): os canais em linhas, cada um com a
 * caixa de receber, a situação em palavra e a ação; "Salvar" é o único botão cheio.
 */
export default function NotificacoesPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/conta">Mais</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Notificações</h1>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Settings />
      </Suspense>
    </main>
  );
}

async function carregar(userId: string) {
  const supabase = await createSupabaseServerClient();
  const [{ data: profile }, { data: link }, { data: log }, { data: resend }, cfg] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("notify_telegram, notify_push, notify_email, quiet_hours_start, quiet_hours_end")
        .eq("id", userId)
        .single(),
      supabase.from("telegram_links").select("chat_id").eq("user_id", userId).maybeSingle(),
      supabase
        .from("notification_log")
        .select("title, channels, sent_at, status, attempts")
        .eq("user_id", userId)
        .order("sent_at", { ascending: false })
        .limit(10),
      supabase
        .from("user_integrations")
        .select("provider")
        .eq("user_id", userId)
        .eq("provider", "resend")
        .maybeSingle(),
      getConfig(["telegram_bot_username"]),
    ]);
  const emailPronto = Boolean(envOpcional().RESEND_API_KEY) || Boolean(resend);
  return { profile, ligado: Boolean(link?.chat_id), log: log ?? [], emailPronto, cfg };
}

function Telegram({ bot, ligado }: { bot: string | undefined; ligado: boolean }) {
  if (!bot) return <Estado tom="neutro">Não configurado nesta instalação</Estado>;
  if (ligado)
    return (
      <>
        <Estado tom="ok">Conectado ao @{bot}</Estado>
        <form action={telegramUnlinkAction}>
          <button className={acaoDeLinha}>Desconectar</button>
        </form>
      </>
    );
  return (
    <>
      <Estado tom="neutro">Não conectado</Estado>
      <TelegramConnect />
    </>
  );
}

async function Settings() {
  const user = await getCurrentUser();
  const { profile, ligado, log, emailPronto, cfg } = await carregar(user.id);
  const linha = "flex flex-col gap-1 py-2";
  const detalhe = "flex flex-col items-start gap-1 pl-8";
  return (
    <>
      <p className="text-texto-medio">
        O app avisa quando o check-in abre e 24 horas antes do voo, e também de conflito de horário,
        trecho faltando, compra repetida e crédito vencendo.
      </p>

      <section aria-labelledby="onde-avisar" className="flex flex-col gap-3">
        <SectionTitle id="onde-avisar">Onde avisar</SectionTitle>
        <form id="preferencias" action={savePrefsAction} hidden />
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          <li className={linha}>
            <Marcar
              form="preferencias"
              name="notify_telegram"
              defaultChecked={profile?.notify_telegram ?? true}
            >
              Telegram
            </Marcar>
            <div className={detalhe}>
              <Telegram bot={cfg.telegram_bot_username ?? undefined} ligado={ligado} />
            </div>
          </li>
          <li className={linha}>
            <Marcar
              form="preferencias"
              name="notify_push"
              defaultChecked={profile?.notify_push ?? true}
            >
              Notificação no celular
            </Marcar>
            <div className={detalhe}>
              <PushToggle />
            </div>
          </li>
          <li className={linha}>
            <Marcar
              form="preferencias"
              name="notify_email"
              defaultChecked={profile?.notify_email ?? false}
              disabled={!emailPronto}
            >
              E-mail
            </Marcar>
            <div className={detalhe}>
              {emailPronto ? (
                <Estado tom="ok">Pronto para enviar</Estado>
              ) : (
                <>
                  <Estado tom="neutro">Falta a chave de e-mail</Estado>
                  <Link href="/app/integracoes" className={acaoDeLinha}>
                    Cadastrar em Integrações <span aria-hidden>›</span>
                  </Link>
                </>
              )}
            </div>
          </li>
        </ul>
        <div className="flex flex-col items-start">
          <p className="text-apagado text-sm">
            Silêncio das {profile?.quiet_hours_start?.slice(0, 5)} às{" "}
            {profile?.quiet_hours_end?.slice(0, 5)}: só chega o aviso de check-in de 24 horas antes.
          </p>
          <Link href="/app/perfil" className={acaoDeLinha}>
            Mudar o horário de silêncio <span aria-hidden>›</span>
          </Link>
        </div>
        <button form="preferencias" className={`${button.primary} self-start`}>
          Salvar
        </button>
      </section>

      <section aria-labelledby="testar" className="flex flex-col gap-2">
        <SectionTitle id="testar">Testar</SectionTitle>
        <TestButton />
      </section>

      {log.length ? (
        <section aria-labelledby="ultimos" className="flex flex-col gap-2">
          <SectionTitle id="ultimos">Últimos avisos</SectionTitle>
          <ul className="divide-linha border-linha flex flex-col divide-y border-y">
            {log.map((l) => {
              const s = situacaoDoAviso({
                status: l.status === "failed" || l.status === "sending" ? l.status : "sent",
                attempts: Number(l.attempts),
                channels: l.channels ?? [],
              });
              return (
                <li key={`${l.sent_at}-${l.title}`} className="flex flex-col gap-0.5 py-3">
                  <span className="text-texto-forte">{l.title}</span>
                  <Estado tom={s.tom}>{s.palavra}</Estado>
                  <span className="text-apagado text-sm">{quandoFoiAvisado(l.sent_at)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
