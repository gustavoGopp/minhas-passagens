import Link from "next/link";
import { Suspense } from "react";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { acaoDeLinha, button, Estado, Marcar, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { envOpcional } from "@/lib/env";
import { getConfig } from "@/lib/notify/config";
import { loadChannelConfig } from "@/lib/notify/dispatch";
import { quandoFoiAvisado, situacaoDoAviso } from "@/lib/notify/situacao";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { savePrefsAction, telegramUnlinkAction } from "./actions";
import { canaisDaTela, type Canal } from "./canais";
import { PushToggle } from "./push-toggle";
import { TelegramConnect } from "./telegram-connect";
import { TestButton } from "./test-button";

export const metadata = { title: "Notificações" };

/**
 * Notificações (visual A3, docs/DESIGN.md): os canais em linhas, cada um com a
 * caixa de receber, a situação em palavra e a ação; "Salvar" é o único botão cheio.
 * Canal que não pode entregar fica com a caixa desmarcada e travada, ao lado do que
 * falta (G3 da auditoria de telas).
 */
export default function NotificacoesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/conta">Mais</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Notificações</h1>
      </div>
      <AvisoDoEndereco busca={searchParams} tipo="preferencias" parametro="salvo" />
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Settings />
      </Suspense>
    </main>
  );
}

async function carregar(userId: string) {
  const supabase = await createSupabaseServerClient();
  const [
    { data: profile },
    { data: link },
    { data: log },
    { data: resend },
    cfg,
    envio,
    { count: aparelhos },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "email, notify_telegram, notify_push, notify_email, quiet_hours_start, quiet_hours_end",
      )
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
    // A mesma configuração que o envio usa; daqui só sai se cada peça existe.
    loadChannelConfig(),
    supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
  ]);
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
    aparelhos: aparelhos ?? 0,
    email: Boolean(profile?.email),
    chaveEmail: emailPronto,
  });
  return { profile, prefs, canais, ligado, log: log ?? [], emailPronto, cfg };
}

/**
 * A caixa de um canal. Se ele não pode entregar, aparece desmarcada e travada, e a
 * preferência salva segue num campo escondido: caixa travada não vai no formulário, e
 * "Salvar" apagaria a escolha.
 */
function CaixaDoCanal({
  name,
  canal,
  marcada,
  children,
}: {
  name: string;
  canal: Canal;
  marcada: boolean;
  children: React.ReactNode;
}) {
  if (canal.pode)
    return (
      <Marcar form="preferencias" name={name} defaultChecked={marcada}>
        {children}
      </Marcar>
    );
  return (
    <>
      <Marcar name={`${name}_travada`} disabled>
        {children}
      </Marcar>
      <input type="hidden" form="preferencias" name={name} value={marcada ? "on" : ""} />
    </>
  );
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
  const { profile, prefs, canais, ligado, log, emailPronto, cfg } = await carregar(user.id);
  const linha = "flex flex-col gap-1 py-2";
  const detalhe = "flex flex-col items-start gap-1 pl-8";
  return (
    <>
      <p className="text-texto-medio">
        O app avisa quando o check-in abre e 24 horas antes do voo, e também de conflito de horário,
        trecho faltando, compra repetida e crédito vencendo.
      </p>

      {canais.nenhum ? (
        <p role="status" className="flex flex-col gap-0.5">
          <Estado tom="problema">Nenhum aviso vai chegar agora.</Estado>
          <span className="text-texto-medio pl-7 text-sm">
            Ligue um dos canais abaixo e toque em Salvar.
          </span>
        </p>
      ) : null}

      <section aria-labelledby="onde-avisar" className="flex flex-col gap-3">
        <SectionTitle id="onde-avisar">Onde avisar</SectionTitle>
        <form id="preferencias" action={savePrefsAction} hidden />
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          <li className={linha}>
            <CaixaDoCanal name="notify_telegram" canal={canais.telegram} marcada={prefs.telegram}>
              Telegram
            </CaixaDoCanal>
            <div className={detalhe}>
              <Telegram bot={cfg.telegram_bot_username ?? undefined} ligado={ligado} />
            </div>
          </li>
          <li className={linha}>
            <CaixaDoCanal name="notify_push" canal={canais.push} marcada={prefs.push}>
              Notificação no celular
            </CaixaDoCanal>
            <div className={detalhe}>
              <PushToggle configurado={canais.push.falta !== "sem-vapid"} />
            </div>
          </li>
          <li className={linha}>
            <CaixaDoCanal name="notify_email" canal={canais.email} marcada={prefs.email}>
              E-mail
            </CaixaDoCanal>
            <div className={detalhe}>
              {canais.email.falta === "sem-email" ? (
                <Estado tom="neutro">Falta o e-mail da conta</Estado>
              ) : emailPronto ? (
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
