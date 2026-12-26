import Link from "next/link";
import { Suspense } from "react";
import { BarraDoDia } from "@/components/barra-do-dia";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import {
  Abridor,
  bloco,
  lista,
  Esperando,
  acaoDeLinha,
  button,
  Estado,
  Chave,
  SectionTitle,
  Voltar,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getConfig } from "@/lib/notify/config";
import { quandoFoiAvisado, situacaoDoAviso } from "@/lib/notify/situacao";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { savePrefsAction, telegramUnlinkAction } from "./actions";
import type { Canal } from "./canais";
import { carregarCanais } from "./dados";
import { PushToggle } from "./push-toggle";
import { TelegramConnect } from "./telegram-connect";
import { TestButton } from "./test-button";

export const metadata = { title: "Notificações" };

/**
 * Notificações (docs/DESIGN.md): os canais em linhas, cada um com a
 * chave de ligar, a situação em palavra e a ação; "Salvar" é o único botão cheio.
 * Canal que não pode entregar fica com a chave desligada e travada, ao lado do que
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
        <h1 className="font-placa text-3xl font-bold">Notificações</h1>
      </div>
      <AvisoDoEndereco busca={searchParams} tipo="preferencias" parametro="salvo" />
      <Suspense fallback={<Esperando />}>
        <Settings />
      </Suspense>
    </main>
  );
}

async function carregar(userId: string) {
  const supabase = await createSupabaseServerClient();
  const [canais, { data: log }, cfg] = await Promise.all([
    carregarCanais(userId),
    supabase
      .from("notification_log")
      .select("title, channels, sent_at, status, attempts")
      .eq("user_id", userId)
      .order("sent_at", { ascending: false })
      .limit(10),
    getConfig(["telegram_bot_username"]),
  ]);
  return { ...canais, log: log ?? [], cfg };
}

/**
 * A chave de um canal. Se ele não pode entregar, aparece desmarcada e travada, e a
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
      <Chave form="preferencias" name={name} defaultChecked={marcada}>
        {children}
      </Chave>
    );
  return (
    <>
      <Chave name={`${name}_travada`} disabled>
        {children}
      </Chave>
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

/** Um canal: o ícone, o nome com a chave de ligar, a situação e a ação. */
function Linha({ icone, children }: { icone: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 py-3">
      <span className="pt-1">
        <Redondo>
          <Icone d={icone} className="text-ceu" />
        </Redondo>
      </span>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </li>
  );
}

/** Quantos dos últimos avisos ficam à vista. */
const A_VISTA = 3;

function Aviso({
  l,
}: {
  l: {
    title: string | null;
    channels: string[] | null;
    sent_at: string;
    status: string;
    attempts: number;
  };
}) {
  const s = situacaoDoAviso({
    status: l.status === "failed" || l.status === "sending" ? l.status : "sent",
    attempts: Number(l.attempts),
    channels: l.channels ?? [],
  });
  return (
    <li className="flex flex-col gap-0.5 py-3">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-texto-forte font-medium">{l.title}</span>{" "}
        <span className="text-apagado shrink-0 text-sm">{quandoFoiAvisado(l.sent_at)}</span>
      </span>
      <span className="text-sm">
        <Estado tom={s.tom}>{s.palavra}</Estado>
      </span>
    </li>
  );
}

async function Settings() {
  const user = await getCurrentUser();
  const { profile, prefs, canais, ligado, log, emailPronto, cfg } = await carregar(user.id);
  return (
    <>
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
        <ul className={lista}>
          <Linha icone={ICONE.telegram}>
            <CaixaDoCanal name="notify_telegram" canal={canais.telegram} marcada={prefs.telegram}>
              Telegram
            </CaixaDoCanal>
            <div className="flex flex-col items-start gap-1">
              <Telegram bot={cfg.telegram_bot_username ?? undefined} ligado={ligado} />
            </div>
          </Linha>
          <Linha icone={ICONE.celular}>
            <CaixaDoCanal name="notify_push" canal={canais.push} marcada={prefs.push}>
              Notificação no celular
            </CaixaDoCanal>
            <div className="flex flex-col items-start gap-1">
              <PushToggle configurado={canais.push.falta !== "sem-vapid"} />
            </div>
          </Linha>
          <Linha icone={ICONE.email}>
            <CaixaDoCanal name="notify_email" canal={canais.email} marcada={prefs.email}>
              E-mail
            </CaixaDoCanal>
            <div className="flex flex-col items-start gap-1">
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
          </Linha>
        </ul>
        <button
          form="preferencias"
          className={`${button.primary} w-full sm:w-auto sm:min-w-40 sm:self-start`}
        >
          Salvar
        </button>
        <details className="group">
          <Abridor>Sobre o que o app avisa</Abridor>
          <div className="text-texto-medio flex flex-col gap-2 pt-1 text-sm">
            <p>
              Na hora: check-in, voo mudado ou cancelado, preço dentro do teto, trecho sem passagem
              a 7 dias, viagens que se chocam a até 14 dias, passagem nova no Gmail com voo em até 7
              dias, crédito na última semana e Gmail desconectado.
            </p>
            <p>No resumo de domingo, às 9h: o que ainda pode esperar.</p>
            <p>Só no app: feriados e preço acima do teto.</p>
            <p>
              Cada aviso chega por um lugar só: o celular. Se ele falhar, vai pelo Telegram ou por
              e-mail.
            </p>
          </div>
        </details>
      </section>

      <section aria-labelledby="silencio" className="flex flex-col gap-2">
        <SectionTitle id="silencio">Silêncio</SectionTitle>
        <div className={`${bloco} flex flex-col gap-2`}>
          <BarraDoDia
            inicio={profile?.quiet_hours_start ?? ""}
            fim={profile?.quiet_hours_end ?? ""}
          />
          <p className="text-texto-medio text-sm">
            Das {profile?.quiet_hours_start?.slice(0, 5)} às {profile?.quiet_hours_end?.slice(0, 5)}{" "}
            só chega o que não pode esperar a manhã, como o check-in de 24 horas antes e o voo
            mudado em cima da hora.
          </p>
          <Link href="/app/perfil" className={`${acaoDeLinha} self-start`}>
            Mudar o horário de silêncio <span aria-hidden>›</span>
          </Link>
        </div>
      </section>

      <section aria-labelledby="testar" className="flex flex-col gap-2">
        <SectionTitle id="testar">Testar</SectionTitle>
        <TestButton />
      </section>

      {log.length ? (
        <section aria-labelledby="ultimos" className="flex flex-col gap-2">
          <SectionTitle id="ultimos">Últimos avisos</SectionTitle>
          <ul className={lista}>
            {log.slice(0, A_VISTA).map((l) => (
              <Aviso key={`${l.sent_at}-${l.title}`} l={l} />
            ))}
          </ul>
          {log.length > A_VISTA ? (
            <details className="group">
              <Abridor>Ver os outros {log.length - A_VISTA}</Abridor>
              <ul className={`${lista} mt-1`}>
                {log.slice(A_VISTA).map((l) => (
                  <Aviso key={`${l.sent_at}-${l.title}`} l={l} />
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
