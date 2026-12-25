import { Suspense } from "react";
import { button, Esperando, acaoDeLinha, Estado, SectionTitle, Voltar } from "@/components/ui";
import { PendingButton } from "@/components/pending-button";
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
import { COLUNAS_DO_CANDIDATO, passagensDe, type Achado } from "@/lib/mail/candidatos";
import { gmailLink } from "@/lib/mail/gmail";
import { idsQueJaPassaram } from "@/lib/mail/passadas";
import { emailsNaoLidos } from "@/lib/mail/nao-lidos";
import { latestScan, RUNNING_STATUSES, scanCounts } from "@/lib/mail/scan";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  avisosDaLeitura,
  linhasDaMudanca,
  textoDoJunto,
  vistaDoCandidato,
  resumoDaRevisao,
} from "@/lib/mail/revisao";
import { todayInBrazil } from "@/lib/trips/draft";
import { listTrips, ultimasMudancas } from "@/lib/trips/repo";
import { Confirmar, FaltaAnthropic, Ocioso, SemGmail, Varrendo } from "./_partes/blocos";
import { motivoDaBuscaParada } from "./_partes/busca-parada";
import { NaoLidos } from "./_partes/nao-lidos";
import { dismissPendingAction, limparPassadasAction } from "./actions";
import { ImportForm, type CandidateView } from "./import-form";

export const metadata = { title: "Importar do Gmail" };
// As ações desta tela avançam a varredura por até ~40 s por chamada.
export const maxDuration = 60;

/**
 * Importar do Gmail (docs/DESIGN.md): um bloco principal para a etapa em
 * que a varredura está (conectar, procurar, confirmar o custo, andamento) e, quando
 * há o que revisar, a lista em linhas com "Importar marcadas".
 */
export default function ImportarPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="font-placa text-3xl font-bold">Importar do Gmail</h1>
        <p className="text-texto-medio">
          O app acha as passagens no seu Gmail, inclusive em arquivados, spam e lixeira, e você
          confere antes de importar. O e-mail não fica guardado.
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
  c: Achado,
  d: CandidateDecision | undefined,
  /** O e-mail entrou na linha de outra passagem deste lote (não está "já cadastrada"). */
  juntoComOutraLinha: boolean,
  /** A passagem da linha em que este e-mail entrou, quando entrou em outra. */
  passagemDaOutraLinha: Pick<Candidate["draft"], "locator" | "legs"> | undefined,
  /** A passagem cadastrada em que esta linha mexe. */
  cadastrada: { locator: string | null; status: string } | undefined,
  /** As observações dos e-mails desta linha, sem as da passagem já cadastrada. */
  notasDosEmails: string,
): CandidateView {
  // Vários e-mails da mesma passagem: a linha mostra a passagem já juntada.
  const draft = d?.junta?.draft ?? c.draft;
  const codigoMudou =
    (cadastrada?.locator ?? "").trim().toUpperCase() !== draft.locator.trim().toUpperCase();
  const avisos = [
    d?.aviso ?? d?.junta?.aviso,
    c.receivedAt ? yearWarning(draft, c.receivedAt) : null,
    ...avisosDaLeitura(notasDosEmails),
  ];
  return {
    id: c.id,
    kind: d?.kind === "duplicate" && juntoComOutraLinha ? "junto" : (d?.kind ?? "new"),
    ...vistaDoCandidato(draft),
    receivedOn: ddmmyyyy(c.receivedAt ? todayInBrazil(c.receivedAt) : null),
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
  const [account, integrations, scan, pending, naoLidos] = await Promise.all([
    getMailAccount(userId),
    listIntegrationsPublic(userId),
    latestScan(supabase, userId),
    supabase
      .from("import_candidates")
      .select(COLUNAS_DO_CANDIDATO)
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("received_at", { ascending: false }),
    emailsNaoLidos(userId),
  ]);
  const candidates = passagensDe(pending.data ?? []);
  const counts = scan ? await scanCounts(supabase, scan.id) : null;
  return {
    account,
    temChave: integrations.some((i) => i.provider === "anthropic"),
    scan,
    counts,
    candidates,
    naoLidos,
  };
}

async function ImportState() {
  const user = await getCurrentUser();
  const { account, temChave, scan, counts, candidates, naoLidos } = await carregar(user.id);
  if (!googleClient() || !account || account.status !== "active")
    return (
      <>
        <SemGmail expirado={account?.status === "expired"} />
        <NaoLidos {...naoLidos} />
      </>
    );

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
                Última busca em {ddmmyyyy(scan.finished_at)}:{" "}
                {naoLidos.total ? "nenhuma passagem nova lida" : "nada novo para importar"}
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
      <NaoLidos {...naoLidos} />
    </>
  );
}

async function Review({ userId, candidates }: { userId: string; candidates: Achado[] }) {
  const [trips, alteradaEm] = await Promise.all([listTrips(userId), ultimasMudancas(userId)]);
  const decisions = decideCandidates({ candidates, ...trips, alteradaEm });
  const decisaoDe = new Map(decisions.map((d) => [d.id, d]));
  const ids = new Set(candidates.map((c) => c.id));
  const passadas = idsQueJaPassaram(decisions, candidates, new Date().toISOString());
  const todas = candidates.map((c) => {
    const d = decisaoDe.get(c.id);
    const outra = d?.coveredBy ? decisaoDe.get(d.coveredBy) : undefined;
    const cadastrada = trips.bookings.find((b) => b.id === d?.bookingId);
    return view(
      c,
      d,
      Boolean(d?.coveredBy && ids.has(d.coveredBy)),
      outra?.junta?.draft ?? candidates.find((x) => x.id === outra?.id)?.draft,
      cadastrada,
      candidates
        .filter((x) => x.id === c.id || d?.junta?.de.includes(x.id))
        .map((x) => x.draft.notes)
        .join("\n"),
    );
  });
  const items = todas.filter((i) => !passadas.has(i.id));
  const jaPassaram = todas
    .filter((i) => passadas.has(i.id))
    .map((i) => ({ ...i, desmarcada: true }));
  const count = (k: CandidateView["kind"]) => items.filter((i) => i.kind === k).length;
  return (
    <section aria-labelledby="revisar" className="flex flex-col gap-3">
      <SectionTitle id="revisar">
        {items.length
          ? resumoDaRevisao({
              new: count("new"),
              update: count("update"),
              cancel: count("cancel"),
              duplicate: count("duplicate"),
              junto: count("junto"),
            })
          : "Nenhuma viagem pela frente para conferir"}
      </SectionTitle>
      {items.length ? (
        <p className="text-texto-medio">
          Confira e desmarque o que não quiser. As já cadastradas, as canceladas e as que tiram
          trecho de uma passagem sua vêm desmarcadas.
        </p>
      ) : null}
      <ImportForm items={items} jaPassaram={jaPassaram} />
      {jaPassaram.length ? (
        <form action={limparPassadasAction}>
          {jaPassaram.map((i) => (
            <input key={i.id} type="hidden" name="passada" value={i.id} />
          ))}
          <PendingButton
            className={button.secondary}
            pendingLabel="Limpando…"
            confirm={`Tirar da lista ${jaPassaram.length === 1 ? "o e-mail de viagem que já passou" : `os ${jaPassaram.length} e-mails de viagens que já passaram`}? Não dá para desfazer. Nada muda nas suas passagens nem no Gmail.`}
          >
            Limpar as que já passaram
          </PendingButton>
        </form>
      ) : null}
      <form action={dismissPendingAction}>
        <PendingButton
          className={acaoDeLinha}
          pendingLabel="Descartando…"
          confirm="Descartar tudo o que está nesta lista, inclusive viagens pela frente? Não dá para desfazer."
        >
          Descartar todas as que sobraram
        </PendingButton>
      </form>
    </section>
  );
}
