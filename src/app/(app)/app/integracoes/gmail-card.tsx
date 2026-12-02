import Link from "next/link";
import { Situacao } from "@/components/icone-de-situacao";
import { PendingButton } from "@/components/pending-button";
import { button } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { situacaoDoGmail } from "@/lib/integrations/situacao";
import { getMailAccount, googleClient } from "@/lib/mail/accounts";
import { disconnectGmailAction, toggleAutoSyncAction } from "./actions";

/** Mensagens da volta da tela de permissão do Google (?gmail=...). */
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
    text: "Falta configurar o acesso ao Google nesta instalação (GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET na Vercel).",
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

const discreto =
  "text-apagado hover:text-texto-forte inline-flex min-h-11 min-w-11 items-center text-sm underline underline-offset-4";

/** Gmail, o bloco principal: situação, leitura automática, procurar passagens e desconectar. */
export async function GmailCard({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const account = await getMailAccount(user.id);
  const configured = Boolean(googleClient());
  const result = params.gmail ? RESULT[params.gmail] : undefined;
  const ativo = account?.status === "active";

  return (
    <section
      aria-labelledby="gmail"
      className="border-linha bg-superficie flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="gmail" className="font-placa text-texto-forte text-lg font-semibold">
          Gmail
        </h2>
        <Situacao {...situacaoDoGmail(account)} />
      </div>
      <p className="text-texto-medio text-sm">
        Encontra as suas passagens nos e-mails de companhias e agências.
        {account?.email ? (
          <>
            {" "}
            Conta: <span className="text-texto-forte">{account.email}</span>, desde{" "}
            {fmt(account.connected_at)}.
          </>
        ) : null}
      </p>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`text-sm ${result.ok ? "text-texto-medio" : "text-erro"}`}
        >
          {result.text}
        </p>
      ) : null}
      {ativo ? (
        <LeituraAutomatica ligada={account.auto_sync} ultima={account.last_sync_at} />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {configured && !ativo ? (
          // Link comum (não prefetch): a rota redireciona para o Google.
          <a href="/api/gmail/start" className={button.primary}>
            {account ? "Reconectar o Gmail" : "Conectar o Gmail"}
          </a>
        ) : null}
        {ativo ? (
          <Link
            href="/app/passagens/importar"
            className="text-texto-forte inline-flex min-h-11 items-center text-sm font-medium"
          >
            Procurar passagens no Gmail <span aria-hidden>&nbsp;›</span>
          </Link>
        ) : null}
      </div>
      {!configured && !ativo ? (
        <p className="text-texto-medio text-sm">
          Para ligar, falta configurar o acesso ao Google nesta instalação (veja o README).
        </p>
      ) : null}
      <ComoUsa />
      {account ? (
        <form action={disconnectGmailAction}>
          <PendingButton
            className={discreto}
            pendingLabel="Desconectando…"
            confirm="Desconectar o Gmail? O app deixa de ler os seus e-mails e o acesso é revogado no Google."
          >
            Desconectar
          </PendingButton>
        </form>
      ) : null}
    </section>
  );
}

function LeituraAutomatica({ ligada, ultima }: { ligada: boolean; ultima: string | null }) {
  return (
    <form
      action={toggleAutoSyncAction}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
    >
      <input type="hidden" name="value" value={ligada ? "off" : "on"} />
      <p className="text-texto-medio text-sm">
        Leitura automática: <strong>{ligada ? "ligada" : "desligada"}</strong>
        {ligada ? ", a cada 30 min" : ""}
        {ligada && ultima ? `. Última em ${fmt(ultima)}.` : ""}
      </p>
      <button type="submit" className={button.secondary}>
        {ligada ? "Desligar" : "Ligar"}
      </button>
    </form>
  );
}

/** O que o app faz com o Gmail, recolhido. */
function ComoUsa() {
  return (
    <details className="group">
      <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
        <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
          ›
        </span>
        Como o app usa o seu Gmail
      </summary>
      <ul className="text-texto-medio flex list-disc flex-col gap-1 pl-5 text-sm">
        <li>Só lê: não envia, não apaga e não altera nada.</li>
        <li>
          Procura também em arquivados, spam e lixeira, só e-mails de companhias e agências. Lê o
          conteúdo apenas quando parece uma passagem, com a sua chave da Anthropic.
        </li>
        <li>O e-mail não fica guardado; ficam só os dados da passagem, que você confere antes.</li>
        <li>
          Também dá para revogar em myaccount.google.com → Segurança → Apps com acesso à sua conta.
        </li>
      </ul>
    </details>
  );
}
