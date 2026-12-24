import { Suspense } from "react";
import { Esperando, acaoDeLinha, Estado, SectionTitle, Voltar } from "@/components/ui";
import { GastoDaIA } from "@/components/gasto-da-ia";
import { getCurrentUser } from "@/lib/auth/current-user";
import { MENSAGEM_DO_TETO } from "@/lib/extract/consumo";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount, googleClient } from "@/lib/mail/accounts";
import {
  decideCandidates,
  yearWarning,
  type Candidate,
  type CandidateDecision,
} from "@/lib/mail/dedupe";
import { gmailLink } from "@/lib/mail/gmail";
import { latestScan, RUNNING_STATUSES, scanCounts } from "@/lib/mail/scan";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  linhasDaMudanca,
  textoDoJunto,
  vistaDoCandidato,
  resumoDaRevisao,
} from "@/lib/mail/revisao";
import { rascunhoGuardado } from "@/lib/trips/draft";
import { listTrips, ultimasMudancas } from "@/lib/trips/repo";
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
      <Suspense fallback={<Esperando />}>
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
  d: CandidateDecision | undefined,
  /** O e-mail entrou na linha de outra passagem deste lote (não está "já cadastrada"). */
  juntoComOutraLinha: boolean,
  /** A passagem da linha em que este e-mail entrou, quando entrou em outra. */
  passagemDaOutraLinha: Pick<Candidate["draft"], "locator" | "legs"> | undefined,
  /** A passagem cadastrada em que esta linha mexe. */
  cadastrada: { locator: string | null; status: string } | undefined,
): CandidateView {
  // Vários e-mails da mesma passagem: a linha mostra a passagem já juntada.
  const draft = d?.junta?.draft ?? c.draft;
  const codigoMudou =
    (cadastrada?.locator ?? "").trim().toUpperCase() !== draft.locator.trim().toUpperCase();
  const avisos = [
    d?.aviso ?? d?.junta?.aviso,
    c.receivedAt ? yearWarning(draft, c.receivedAt) : null,
  ];
  return {
    id: c.id,
    kind: d?.kind === "duplicate" && juntoComOutraLinha ? "junto" : (d?.kind ?? "new"),
    ...vistaDoCandidato(draft),
    receivedOn: ddmmyyyy(c.receivedAt),
    gmailUrl: c.messageId ? gmailLink(c.messageId) : null,
    warning: avisos.filter(Boolean).join(" ") || null,
    emails: d?.junta?.de.length ?? 1,
    desmarcada: d?.desmarcada ?? false,
    mudancas: [
      // Passagem cadastrada como cancelada que um e-mail mais novo cita de novo.
      ...(d?.kind === "update" && cadastrada?.status === "cancelled"
        ? ["A passagem está cancelada no app; ao importar, volta a valer."]
        : []),
      ...(d?.kind === "update" && codigoMudou
        ? [
            `O código da passagem passa de ${cadastrada?.locator || "nenhum"} para ${draft.locator}.`,
          ]
        : []),
      ...linhasDaMudanca(d?.mudanca),
    ],
    pergunta: d?.pergunta ?? null,
    junto:
      d?.kind === "duplicate" && juntoComOutraLinha ? textoDoJunto(passagemDaOutraLinha) : null,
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
          candidatos={(counts?.candidate ?? 0) + (counts?.processing ?? 0)}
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
  const [trips, alteradaEm] = await Promise.all([listTrips(userId), ultimasMudancas(userId)]);
  const decisions = decideCandidates({ candidates, ...trips, alteradaEm });
  const decisaoDe = new Map(decisions.map((d) => [d.id, d]));
  const ids = new Set(candidates.map((c) => c.id));
  const items = candidates.map((c) => {
    const d = decisaoDe.get(c.id);
    const outra = d?.coveredBy ? decisaoDe.get(d.coveredBy) : undefined;
    const cadastrada = trips.bookings.find((b) => b.id === d?.bookingId);
    return view(
      c,
      d,
      Boolean(d?.coveredBy && ids.has(d.coveredBy)),
      outra?.junta?.draft ?? candidates.find((x) => x.id === outra?.id)?.draft,
      cadastrada,
    );
  });
  const count = (k: CandidateView["kind"]) => items.filter((i) => i.kind === k).length;
  return (
    <section aria-labelledby="revisar" className="flex flex-col gap-3">
      <SectionTitle id="revisar">
        {resumoDaRevisao({
          new: count("new"),
          update: count("update"),
          cancel: count("cancel"),
          duplicate: count("duplicate"),
          junto: count("junto"),
        })}
      </SectionTitle>
      <p className="text-texto-medio">
        Confira e desmarque o que não quiser. As já cadastradas, as canceladas e as que tiram trecho
        de uma passagem sua vêm desmarcadas.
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
