import Link from "next/link";
import { PendingButton } from "@/components/pending-button";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getMailAccount, googleClient } from "@/lib/mail/accounts";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { Abridor, acaoDeLinha, bloco, button, Estado } from "@/components/ui";
import { situacaoDoGmail } from "@/lib/integrations/situacao";
import { disconnectGmailAction, toggleAutoSyncAction } from "./actions";

/** Mensagens da volta do consentimento do Google (?gmail=...). */
const RESULT: Record<string, { ok: boolean; text: string }> = {
  conectado: { ok: true, text: "Gmail conectado." },
  negado: { ok: false, text: "Você não autorizou o acesso no Google. Nada foi guardado." },
  escopo: {
    ok: false,
    text: "A permissão de leitura do Gmail ficou desmarcada na tela do Google. Tente de novo e deixe-a marcada.",
  },
  "sem-acesso-continuo": {
    ok: false,
    text: "O Google não liberou o acesso contínuo. Remova o app em myaccount.google.com → Segurança → Apps com acesso e conecte de novo.",
  },
  estado: { ok: false, text: "O link de volta expirou ou não é desta sessão. Tente de novo." },
  configurar: {
    ok: false,
    text: "Falta configurar o cliente OAuth do Google nesta instalação (GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET na Vercel).",
  },
  falha: {
    ok: false,
    text: "Não foi possível falar com o Google agora. Tente de novo em instantes.",
  },
};

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(
    new Date(iso),
  );

/**
 * Bloco do Gmail: a situação em palavra, para que serve, o que o app lê e não lê
 * (recolhido) e "Conectar o Gmail" como único botão cheio da tela.
 */
export async function GmailCard({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const account = await getMailAccount(user.id);
  const configured = Boolean(googleClient());
  const result = params.gmail ? RESULT[params.gmail] : undefined;
  const s = situacaoDoGmail(account);
  const ativo = account?.status === "active";

  return (
    <section aria-labelledby="gmail-title" className={`${bloco} flex flex-col gap-3`}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <Redondo>
            <Icone d={ICONE.email} className="text-ceu" />
          </Redondo>
          <div className="flex flex-col">
            <h2
              id="gmail-title"
              className="font-placa text-texto-forte text-xl leading-tight font-bold"
            >
              Gmail
            </h2>
            <Estado tom={s.tom}>{s.palavra}</Estado>
          </div>
        </div>
        {account ? (
          <p className="text-apagado text-sm">
            {account.email ? `${account.email}, ` : ""}conectado em {fmt(account.connected_at)}
            {account.last_refresh_ok_at
              ? `; acesso confirmado em ${fmt(account.last_refresh_ok_at)}`
              : ""}
          </p>
        ) : null}
      </div>

      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={result.ok ? "text-sucesso" : "text-erro"}
        >
          {result.text}
        </p>
      ) : null}

      <p className="text-texto-medio">
        Acha as suas passagens nos e-mails de companhias aéreas e agências. Só leitura: o app não
        envia, apaga nem altera nada.
      </p>

      {ativo ? (
        <form action={toggleAutoSyncAction} className="flex flex-wrap items-center gap-x-3">
          <input type="hidden" name="value" value={account.auto_sync ? "off" : "on"} />
          <span className="text-texto-medio">
            Leitura automática dos e-mails novos:{" "}
            <span className="text-texto-forte font-medium">
              {account.auto_sync ? "ligada, a cada 30 min" : "desligada"}
            </span>
            {account.auto_sync && account.last_sync_at
              ? `. Última em ${fmt(account.last_sync_at)}.`
              : ""}
          </span>
          <button type="submit" className={acaoDeLinha}>
            {account.auto_sync ? "Desligar" : "Ligar"}
          </button>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {!configured ? (
          <p className="text-texto-medio">
            Para ligar, o dono da instalação configura o acesso ao Google (veja o README).
          </p>
        ) : !ativo ? (
          // Link comum (não prefetch): a rota redireciona para o Google.
          <a href="/api/gmail/start" className={button.primary}>
            {account ? "Reconectar o Gmail" : "Conectar o Gmail"}
          </a>
        ) : (
          <Link href="/app/passagens/importar" className={button.secondary}>
            Procurar passagens no Gmail
          </Link>
        )}
        {account ? (
          <form action={disconnectGmailAction}>
            {/* Pergunta antes: revoga o acesso no Google (decisão do dono em 02/12). */}
            <PendingButton
              className={acaoDeLinha}
              pendingLabel="Desconectando…"
              confirm="Desconectar o Gmail? O app deixa de ler os seus e-mails e o acesso é revogado no Google."
            >
              Desconectar e revogar o acesso
            </PendingButton>
          </form>
        ) : null}
      </div>
      {/* Antes de conectar, aberto: é o que a pessoa está autorizando. */}
      <details className="group" open={!ativo}>
        <Abridor>O que o app lê e como desligar</Abridor>
        <ul className="text-apagado flex list-disc flex-col gap-1 pt-1 pl-5 text-sm">
          <li>O app procura também em arquivados, spam e lixeira.</li>
          <li>
            Só o que parece passagem é lido, com a sua chave da Anthropic. O e-mail não fica
            guardado; ficam só os dados da passagem.
          </li>
          <li>Você revisa tudo antes de importar e pode desconectar quando quiser.</li>
          <li>
            Também dá para revogar em myaccount.google.com, em Segurança, Apps com acesso à sua
            conta.
          </li>
        </ul>
      </details>
    </section>
  );
}
