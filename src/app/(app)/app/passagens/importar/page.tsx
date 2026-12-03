import { Suspense } from "react";
import { acaoDeLinha, Estado, SectionTitle, Voltar } from "@/components/ui";
import { GastoDaIA } from "@/components/gasto-da-ia";
import { getCurrentUser } from "@/lib/auth/current-user";
import { MENSAGEM_DO_TETO } from "@/lib/extract/consumo";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount, googleClient } from "@/lib/mail/accounts";
import { decideCandidates, yearWarning, type Candidate } from "@/lib/mail/dedupe";
import { gmailLink } from "@/lib/mail/gmail";
import { latestScan, RUNNING_STATUSES, scanCounts } from "@/lib/mail/scan";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { vistaDoCandidato, resumoDaRevisao } from "@/lib/mail/revisao";
import { rascunhoGuardado } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { Confirmar, FaltaAnthropic, Ocioso, SemGmail, Varrendo } from "./_partes/blocos";
import { motivoDaBuscaParada } from "./_partes/busca-parada";
import { dismissPendingAction } from "./actions";
import { ImportForm, type CandidateView } from "./import-form";

export const metadata = { title: "Importar do Gmail" };
// As ações desta tela avançam a varredura por até ~40 s por chamada.
export const maxDuration = 60;

/**
 * Importar do Gmail (visual A3, docs/DESIGN.md): um bloco principal para a etapa em
 * que a varredura está (conectar, procurar, confirmar o custo, andamento) e, quando
 * há o que revisar, a lista em linhas com "Importar marcadas".
 */
export default function ImportarPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Importar do Gmail</h1>
        <p className="text-texto-medio">
          Procura no seu Gmail, inclusive em arquivados, spam e lixeira, os e-mails de companhias e
          agências, lê só os que parecem passagens e mostra tudo aqui para você conferir antes de
          importar. O e-mail em si não fica guardado.
        </p>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <ImportState />
      </Suspense>
      <Suspense fallback={null}>
        <GastoDaIA />
      </Suspense>
    </main>
  );
}

const ddmmyyyy = (iso: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—";

function view(
  c: Candidate & { messageId: string | null },
  kind: CandidateView["kind"],
): CandidateView {
  return {
    id: c.id,
    kind,
    ...vistaDoCandidato(c.draft),
    receivedOn: ddmmyyyy(c.receivedAt),
    gmailUrl: c.messageId ? gmailLink(c.messageId) : null,
    warning: c.receivedAt ? yearWarning(c.draft, c.receivedAt) : null,
  };
}

async function carregar(userId: string) {
  const supabase = await createSupabaseServerClient();
  const [account, integrations, scan, pending] = await Promise.all([
    getMailAccount(userId),
    listIntegrationsPublic(userId),
    latestScan(supabase, userId),
    supabase
      .from("import_candidates")
      .select("id, received_at, draft, mail_messages(provider_message_id)")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("received_at", { ascending: false }),
  ]);
  const candidates = (pending.data ?? []).map((c) => ({
    id: c.id as string,
    receivedAt: (c.received_at as string) ?? "",
    draft: rascunhoGuardado(c.draft),
    messageId: c.mail_messages?.provider_message_id ?? null,
  }));
  const counts = scan ? await scanCounts(supabase, scan.id) : null;
  return {
    account,
    temChave: integrations.some((i) => i.provider === "anthropic"),
    scan,
    counts,
    candidates,
  };
}

async function ImportState() {
  const user = await getCurrentUser();
  const { account, temChave, scan, counts, candidates } = await carregar(user.id);
  if (!googleClient() || !account || account.status !== "active")
    return <SemGmail expirado={account?.status === "expired"} />;

  const running = scan && RUNNING_STATUSES.includes(scan.status);
  return (
    <>
      {!temChave ? <FaltaAnthropic /> : null}
      {running ? (
        <Varrendo
          status={scan.status}
          noTeto={scan.last_error === MENSAGEM_DO_TETO}
          automatica={scan.kind === "sync"}
        />
      ) : scan?.status === "awaiting_confirmation" ? (
        <Confirmar
          candidatos={counts?.candidate ?? 0}
          total={counts?.total ?? 0}
          temChave={temChave}
        />
      ) : candidates.length === 0 ? (
        <Ocioso
          antes={
            scan?.status === "review" ? (
              <Estado tom="ok">
                Última busca em {ddmmyyyy(scan.finished_at)}: nada novo para importar
              </Estado>
            ) : scan?.status === "error" ? (
              <p role="alert" className="text-erro">
                {motivoDaBuscaParada(scan.last_error, MENSAGEM_DO_TETO)}
              </p>
            ) : null
          }
        />
      ) : null}
      {candidates.length ? <Review userId={user.id} candidates={candidates} /> : null}
    </>
  );
}

async function Review({
  userId,
  candidates,
}: {
  userId: string;
  candidates: (Candidate & { messageId: string | null })[];
}) {
  const trips = await listTrips(userId);
  const decisions = decideCandidates({ candidates, ...trips });
  const kindOf = new Map(decisions.map((d) => [d.id, d.kind]));
  const items = candidates.map((c) => view(c, kindOf.get(c.id) ?? "new"));
  const count = (k: CandidateView["kind"]) => items.filter((i) => i.kind === k).length;
  return (
    <section aria-labelledby="revisar" className="flex flex-col gap-3">
      <SectionTitle id="revisar">
        {resumoDaRevisao({
          new: count("new"),
          update: count("update"),
          cancel: count("cancel"),
          duplicate: count("duplicate"),
        })}
      </SectionTitle>
      <p className="text-texto-medio">
        Confira e desmarque o que não quiser. As já cadastradas vêm desmarcadas.
      </p>
      <ImportForm items={items} />
      <form action={dismissPendingAction}>
        <button type="submit" className={acaoDeLinha}>
          Descartar todas as que sobraram
        </button>
      </form>
    </section>
  );
}
