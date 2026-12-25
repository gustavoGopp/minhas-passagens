import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exigir } from "@/lib/supabase/exigir";
import { registrarFalha } from "@/lib/falhas";
import {
  cabeNoTeto,
  MENSAGEM_DO_TETO,
  registrarChamadas,
  reservarLeitura,
  type OrigemDaExtracao,
} from "@/lib/extract/consumo";
import { AVISO_EMAIL_CORTADO, entradaDoEmail, extractBookings } from "@/lib/extract/extract";
import { MAX_TENTATIVAS_POR_EMAIL } from "@/lib/extract/limites";
import { getDecryptedKeyWith } from "@/lib/integrations/repo";
import { draftFromExtraction, todayInBrazil } from "@/lib/trips/draft";
import { googleClient } from "./accounts";
import {
  getBody,
  getMeta,
  GmailError,
  GmailFormatoError,
  listMessageIds,
  scanQueries,
} from "./gmail";
import { gmailProfile, OAuthError, refreshAccessToken } from "./google-oauth";
import { lerVouchers } from "./voucher";
import { bodyDecision, corpoFalaDoVoo, classify, headerDecision, senderDomain } from "./prefilter";

/**
 * Varredura do Gmail em etapas curtas (cabe no tempo de uma função da Vercel e
 * pode ser retomada por qualquer chamada: a tela ou o agendador):
 * listing (ids) → filtering (cabeçalhos, sem IA) → awaiting_confirmation (o dono
 * confirma o custo) → processing (corpo, pré-filtro e extração com a chave dele) → review.
 * Nada do conteúdo do e-mail é gravado: só metadados e o rascunho da passagem.
 */
export type ScanStatus =
  | "listing"
  | "filtering"
  | "awaiting_confirmation"
  | "processing"
  | "review"
  | "cancelled"
  | "error";

export const ACTIVE_STATUSES: ScanStatus[] = [
  "listing",
  "filtering",
  "awaiting_confirmation",
  "processing",
];
/** Estados que avançam sozinhos (sem esperar o dono). */
export const RUNNING_STATUSES: ScanStatus[] = ["listing", "filtering", "processing"];

export interface ScanRow {
  id: string;
  user_id: string;
  /** full: varredura histórica (pede confirmação); sync: e-mails novos (leitura automática ligada). */
  kind?: "full" | "sync";
  status: ScanStatus;
  query_index: number;
  page_token: string | null;
  last_error: string | null;
  created_at: string;
  confirmed_at: string | null;
  finished_at: string | null;
}

/** E-mail ainda sem resposta. "processing" numa leitura parada é uma queda no meio. */
export const NA_FILA = ["listed", "candidate", "processing"];

const SCAN_COLS =
  "id, user_id, kind, status, query_index, page_token, last_error, created_at, confirmed_at, finished_at";
/** Mensagens "processing" paradas há mais que isto voltam para a fila (queda no meio). */
const STALE_PROCESSING_MS = 10 * 60_000;

export async function latestScan(admin: SupabaseClient, userId: string): Promise<ScanRow | null> {
  const { data, error } = await admin
    .from("mail_scans")
    .select(SCAN_COLS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`mail_scans: ${error.message}`);
  return (data as ScanRow | null) ?? null;
}

/**
 * Começa uma varredura (uma ativa por usuário; o índice único garante). Uma
 * leitura automática em andamento (por exemplo, parada no teto diário) vira a
 * busca completa: os e-mails que faltavam seguem nela, que pede confirmação do
 * custo e fica fora do teto (P25, C10).
 */
export async function startScan(admin: SupabaseClient, userId: string): Promise<void> {
  const current = await latestScan(admin, userId);
  if (current && ACTIVE_STATUSES.includes(current.status)) {
    if (current.kind === "sync") {
      await setScan(admin, current.id, {
        kind: "full",
        status: "listing",
        query_index: 0,
        page_token: null,
        last_error: null,
      });
      await levarSobras(admin, userId, current.id);
    }
    return;
  }
  const { data, error } = await admin
    .from("mail_scans")
    .insert({ user_id: userId, status: "listing" })
    .select("id")
    .single();
  if (error && /duplicate key/i.test(error.message)) return;
  if (error || !data) throw new Error(`mail_scans: ${error?.message}`);
  await levarSobras(admin, userId, data.id as string);
}

/**
 * O que ficou na fila de leituras paradas entra na busca completa que começa: ela não lista de
 * novo o que já foi visto, e nela o custo passa pela confirmação da pessoa.
 */
async function levarSobras(admin: SupabaseClient, userId: string, scanId: string) {
  exigir(
    await admin
      .from("mail_messages")
      .update({ scan_id: scanId })
      .eq("user_id", userId)
      .in("status", NA_FILA)
      .neq("scan_id", scanId),
    "mail_messages",
  );
}

async function setScan(admin: SupabaseClient, id: string, patch: Partial<ScanRow>) {
  const { error } = await admin.from("mail_scans").update(patch).eq("id", id);
  if (error) throw new Error(`mail_scans: ${error.message}`);
}

/**
 * Troca a etapa só se ela ainda for a esperada. Devolve false quando a pessoa (Cancelar,
 * busca completa) ou outra rodada mexeu antes: aí vale o que está gravado.
 */
export async function mudarEtapa(
  admin: SupabaseClient,
  id: string,
  de: ScanStatus,
  patch: Partial<ScanRow>,
  tipo?: ScanRow["kind"],
): Promise<boolean> {
  const muda = admin.from("mail_scans").update(patch).eq("id", id).eq("status", de);
  const { data, error } = await (tipo ? muda.eq("kind", tipo) : muda).select("id");
  if (error) throw new Error(`mail_scans: ${error.message}`);
  return Boolean(data?.length);
}

/**
 * Fecha a leitura. Se um e-mail novo entrou bem nessa hora, reabre para ele não ficar para
 * trás. Devolve a etapa que ficou, ou null se outra rodada (ou a pessoa) mexeu antes.
 */
async function fecharLeitura(
  admin: SupabaseClient,
  id: string,
  de: ScanStatus,
): Promise<ScanStatus | null> {
  const fim = { status: "review" as const, finished_at: new Date().toISOString() };
  if (!(await mudarEtapa(admin, id, de, fim))) return null;
  if (!(await scanCounts(admin, id)).listed) return "review";
  const volta = { status: "filtering" as const, finished_at: null };
  return (await mudarEtapa(admin, id, "review", volta)) ? "filtering" : null;
}

const ESTADOS_DA_MENSAGEM = [
  "listed",
  "skipped",
  "candidate",
  "processing",
  "extracted",
  "not_booking",
  "error",
] as const;

/**
 * Conta mensagens por estado (para a tela e para decidir a próxima etapa). A conta é feita
 * no banco: uma leitura das linhas para em mil, e a fila pode ter mais do que isso.
 */
export async function scanCounts(admin: SupabaseClient, scanId: string) {
  const pares = await Promise.all(
    ESTADOS_DA_MENSAGEM.map(async (estado) => {
      const { count, error } = await admin
        .from("mail_messages")
        .select("id", { count: "exact", head: true })
        .eq("scan_id", scanId)
        .eq("status", estado);
      if (error) throw new Error(`mail_messages: ${error.message}`);
      return [estado, count ?? 0] as const;
    }),
  );
  const total = pares.reduce((n, [, c]) => n + c, 0);
  return { ...Object.fromEntries(pares), total } as { total: number } & Record<string, number>;
}

export async function accessToken(admin: SupabaseClient, userId: string, f: typeof fetch) {
  const client = googleClient();
  if (!client) throw new Error("Cliente OAuth do Google não configurado.");
  const refresh = await getDecryptedKeyWith(admin, userId, "gmail");
  if (!refresh) throw new OAuthError("invalid_grant", "Gmail não conectado.");
  try {
    return (await refreshAccessToken(client, refresh, f)).accessToken;
  } catch (e) {
    if (e instanceof OAuthError && e.revoked) {
      const marca = await admin
        .from("mail_accounts")
        .update({ status: "expired", last_error: e.message.slice(0, 300) })
        .eq("user_id", userId);
      if (marca.error) await registrarFalha("gmail:marcar-expirado", marca.error);
    }
    throw e;
  }
}

/**
 * Avança a varredura até `deadline` (epoch ms). Devolve o estado ao final.
 * Etapas idempotentes: pode ser chamada em paralelo pela tela e pelo agendador
 * (cada mensagem é reservada antes da extração, para não pagar duas vezes).
 */
export async function advanceScan(
  admin: SupabaseClient,
  scan: ScanRow,
  deadline: number,
  f: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<ScanStatus> {
  if (!RUNNING_STATUSES.includes(scan.status)) return scan.status;
  let token: string;
  try {
    token = await accessToken(admin, scan.user_id, f);
  } catch (e) {
    // Só o acesso encerrado para a leitura. Google fora do ar: a fila espera a próxima rodada.
    if (!(e instanceof OAuthError && e.revoked)) throw e;
    const erro = { status: "error" as const, last_error: (e as Error).message.slice(0, 300) };
    return (await mudarEtapa(admin, scan.id, scan.status, erro)) ? "error" : scan.status;
  }
  let status = scan.status;
  let queryIndex = scan.query_index;
  let pageToken = scan.page_token;

  const falharam = new Map<string, unknown>();
  while (clock() < deadline) {
    // Relê o estado a cada passo: "Cancelar" e "busca completa" na tela valem na hora.
    const { data: agora } = await admin
      .from("mail_scans")
      .select("status, kind")
      .eq("id", scan.id)
      .maybeSingle();
    if (agora && (agora.status !== status || (scan.kind && agora.kind !== scan.kind)))
      return agora.status as ScanStatus;
    if (status === "listing") {
      const queries = scanQueries();
      const page = await listMessageIds(token, queries[queryIndex], pageToken, f);
      if (page.ids.length) {
        // Mensagens já vistas numa varredura anterior ficam como estão (não reprocessa).
        const { error } = await admin.from("mail_messages").upsert(
          page.ids.map((id) => ({
            user_id: scan.user_id,
            scan_id: scan.id,
            provider_message_id: id,
            status: "listed",
          })),
          { onConflict: "user_id,provider_message_id", ignoreDuplicates: true },
        );
        if (error) throw new Error(`mail_messages: ${error.message}`);
      }
      pageToken = page.nextPageToken;
      if (!pageToken) queryIndex++;
      const seguinte = queryIndex >= queries.length ? "filtering" : "listing";
      const patch = { status: seguinte, query_index: queryIndex, page_token: pageToken } as const;
      if (await mudarEtapa(admin, scan.id, "listing", patch)) status = seguinte;
      continue;
    }

    if (status === "filtering") {
      if (await filtrarLote(admin, scan.id, token, f, falharam, () => clock() >= deadline)) {
        const counts = await scanCounts(admin, scan.id);
        // Sincronização: o dono já autorizou a leitura automática; varredura cheia pede confirmação.
        // "processing" é leitura que caiu no meio: a etapa da IA a devolve à fila.
        const temCandidato = (counts.candidate ?? 0) + (counts.processing ?? 0) > 0;
        const seguinte = scan.kind === "sync" ? "processing" : "awaiting_confirmation";
        const nova = temCandidato
          ? (await mudarEtapa(admin, scan.id, "filtering", { status: seguinte }, scan.kind)) &&
            seguinte
          : await fecharLeitura(admin, scan.id, "filtering");
        if (!nova) continue;
        status = nova;
        if (!RUNNING_STATUSES.includes(status)) return status;
      }
      continue;
    }

    if (status === "processing") {
      const apiKey = await getDecryptedKeyWith(admin, scan.user_id, "anthropic").catch(() => null);
      if (!apiKey) {
        const erro = {
          status: "error" as const,
          last_error: "Falta a chave da Anthropic em Integrações.",
        };
        if (await mudarEtapa(admin, scan.id, "processing", erro)) return "error";
        continue;
      }
      // Reservas antigas (queda no meio) voltam para a fila, até a 3ª tentativa;
      // depois viram erro e não são cobradas de novo (P25).
      const parada = new Date(clock() - STALE_PROCESSING_MS).toISOString();
      exigir(
        await admin
          .from("mail_messages")
          .update({
            status: "error",
            error: `Leitura interrompida ${MAX_TENTATIVAS_POR_EMAIL} vezes: ${MAX_TENTATIVAS_POR_EMAIL} tentativas sem resposta.`,
          })
          .eq("scan_id", scan.id)
          .eq("status", "processing")
          .gte("attempts", MAX_TENTATIVAS_POR_EMAIL)
          .lt("updated_at", parada),
        "mail_messages",
      );
      exigir(
        await admin
          .from("mail_messages")
          .update({ status: "candidate" })
          .eq("scan_id", scan.id)
          .eq("status", "processing")
          .lt("attempts", MAX_TENTATIVAS_POR_EMAIL)
          .lt("updated_at", parada),
        "mail_messages",
      );

      // Teto diário: a leitura automática espera o dia seguinte (P25).
      const lei = { origem: origemDe(scan), agora: clock() };
      if (!(await cabeNoTeto(scan.user_id, lei.origem, lei.agora, admin))) {
        if (scan.last_error !== MENSAGEM_DO_TETO)
          await setScan(admin, scan.id, { last_error: MENSAGEM_DO_TETO });
        return status;
      }
      if (scan.last_error === MENSAGEM_DO_TETO) {
        await setScan(admin, scan.id, { last_error: null });
        scan = { ...scan, last_error: null };
      }

      const m = await proximoDaFila(admin, scan.id);
      if (!m) {
        const counts = await scanCounts(admin, scan.id);
        if ((counts.processing ?? 0) > 0) return status; // outra chamada está terminando
        const nova = await fecharLeitura(admin, scan.id, "processing");
        if (!nova) continue;
        status = nova;
        if (status === "review") return status;
        continue;
      }
      // Reserva: só quem mudar candidate → processing extrai (não paga duas vezes).
      // Cada reserva conta uma tentativa; a conferência do valor atual impede que
      // duas chamadas em paralelo contem a mesma tentativa.
      const claimed = await admin
        .from("mail_messages")
        .update({ status: "processing", attempts: Number(m.attempts ?? 0) + 1 })
        .eq("id", m.id)
        .eq("status", "candidate")
        .eq("attempts", m.attempts)
        .select("id");
      if (!claimed.data?.length) continue;
      const fim = await processMessage(admin, scan, m, token, apiKey, f, lei, deadline);
      if (fim === "stop") return "error";
      continue;
    }
    break;
  }
  return status;
}

/** O e-mail não existe mais, ou não dá para ler: tentar de novo não adianta. */
const semVolta = (e: unknown) =>
  (e instanceof GmailError && [400, 404, 410].includes(e.status)) || e instanceof GmailFormatoError;
/** O Gmail pediu para parar (limite, acesso): não é culpa deste e-mail. */
const gmailPediuParaParar = (e: unknown) =>
  e instanceof GmailError && [401, 403, 429].includes(e.status);

/**
 * Filtra um lote pelo cabeçalho. Devolve true quando a fila acabou. Um e-mail com problema
 * não prende os outros: o que não existe mais sai da fila; o que falha por outro motivo, com
 * o Gmail no ar, tem 3 rodadas (`falharam` guarda os desta) e depois vira erro. Gmail fora do
 * ar ou no limite interrompe a rodada sem contar tentativa.
 */
async function filtrarLote(
  admin: SupabaseClient,
  scanId: string,
  token: string,
  f: typeof fetch,
  falharam: Map<string, unknown>,
  acabouOTempo: () => boolean,
): Promise<boolean> {
  const { data, error } = await admin
    .from("mail_messages")
    .select("id, provider_message_id, attempts")
    .eq("scan_id", scanId)
    .eq("status", "listed")
    .order("attempts")
    .limit(25);
  if (error) throw new Error(`mail_messages: ${error.message}`);
  if (!data?.length) return true;
  const lote = data.filter((m) => !falharam.has(m.id as string));
  // Só sobrou o que já falhou nesta rodada: a próxima tenta de novo.
  if (!lote.length) throw falharam.get(data[0].id as string);
  const gravar = async (id: string, patch: Record<string, unknown>) =>
    exigir(
      // Só enquanto está na fila: a tela e o agendador podem pegar o mesmo lote.
      await admin.from("mail_messages").update(patch).eq("id", id).eq("status", "listed"),
      "mail_messages",
    );
  for (const m of lote) {
    if (acabouOTempo()) break;
    const id = m.id as string;
    try {
      const meta = await getMeta(token, m.provider_message_id as string, f);
      await gravar(id, {
        status: headerDecision(meta) === "candidate" ? "candidate" : "skipped",
        received_at: meta.receivedAt,
        sender_domain: senderDomain(meta.from).slice(0, 255) || null,
        class: classify(meta.subject, ""),
        attempts: 0,
      });
    } catch (e) {
      if (gmailPediuParaParar(e)) throw e;
      if (e instanceof GmailError && semVolta(e)) {
        await gravar(id, { status: "skipped" });
        continue;
      }
      // Se o Gmail nem responde pelo perfil, o problema não é o e-mail: lança e para aqui.
      await gmailProfile(token, f);
      const tentativas = Number(m.attempts ?? 0) + 1;
      const desiste = semVolta(e) || tentativas >= MAX_TENTATIVAS_POR_EMAIL;
      await gravar(id, {
        attempts: tentativas,
        ...(desiste ? { status: "error", error: (e as Error).message.slice(0, 300) } : {}),
      });
      if (!desiste) falharam.set(id, e);
    }
  }
  return false;
}

/** Mudança e cancelamento primeiro: o teto do dia não pode deixá-los para amanhã. */
async function proximoDaFila(admin: SupabaseClient, scanId: string) {
  const fila = () =>
    admin
      .from("mail_messages")
      .select("id, provider_message_id, received_at, attempts")
      .eq("scan_id", scanId)
      .eq("status", "candidate");
  for (const q of [fila().in("class", ["change", "cancellation"]), fila()]) {
    const { data, error } = await q.order("received_at", { ascending: false }).limit(1);
    if (error) throw new Error(`mail_messages: ${error.message}`);
    if (data?.length) return data[0];
  }
  return null;
}

/** A reserva da leitura falhou no banco: o erro sobe para a rodada, não vira erro do e-mail. */
class ReservaIndisponivel extends Error {
  constructor(readonly causa: unknown) {
    super("reserva da leitura indisponível");
  }
}

/** Leitura automática (sync) conta no teto diário; a busca completa confirmada pelo dono, não. */
const origemDe = (scan: ScanRow): OrigemDaExtracao =>
  scan.kind === "sync" ? "automatica" : "varredura";

async function processMessage(
  admin: SupabaseClient,
  scan: ScanRow,
  m: { id: string; provider_message_id: string; received_at: string | null; attempts?: unknown },
  token: string,
  apiKey: string,
  f: typeof fetch,
  { origem, agora }: { origem: OrigemDaExtracao; agora: number },
  prazo: number,
): Promise<"ok" | "stop"> {
  const done = async (patch: Record<string, unknown>) => {
    exigir(await admin.from("mail_messages").update(patch).eq("id", m.id), "mail_messages");
  };
  const lido = await getBody(token, m.provider_message_id, f).catch((e: unknown) => ({ erro: e }));
  if ("erro" in lido) {
    const e = lido.erro;
    // Limite do Gmail, ou Gmail fora do ar: não é culpa do e-mail, e não conta tentativa.
    const noAr = () => gmailProfile(token, f).then(Boolean, () => false);
    if (!semVolta(e) && (gmailPediuParaParar(e) || !(await noAr()))) {
      await done({ status: "candidate", attempts: Number(m.attempts ?? 0) });
      throw e;
    }
    // Apagado no Gmail enquanto esperava: não há o que ler, nem o que conferir.
    if (e instanceof GmailError && [404, 410].includes(e.status)) {
      await done({ status: "skipped" });
      return "ok";
    }
    // A reserva já contou esta tentativa. Falha passageira volta para a fila e para a rodada.
    if (semVolta(e) || Number(m.attempts ?? 0) + 1 >= MAX_TENTATIVAS_POR_EMAIL) {
      await done({ status: "error", error: (e as Error).message.slice(0, 300) });
      return "ok";
    }
    await done({ status: "candidate" });
    throw e;
  }
  const { meta, text } = lido;
  try {
    // Voucher da companhia: lido sem IA, espera a pessoa confirmar em Créditos.
    const recebidoEm = meta.receivedAt || m.received_at || "";
    const vouchers = lerVouchers({ de: meta.from, texto: text, recebidoEm });
    const guardar = async (rascunhos: object[]) => {
      if (!rascunhos.length) return;
      const linhas = rascunhos.map((draft) => ({
        user_id: scan.user_id,
        message_id: m.id,
        received_at: recebidoEm || null,
        draft,
      }));
      const { error } = await admin.from("import_candidates").insert(linhas);
      if (error) throw new Error(`import_candidates: ${error.message}`);
    };
    const dosVouchers = vouchers.map((voucher) => ({ voucher }));
    const soVoucher = async () => {
      await guardar(dosVouchers);
      await done({ status: "extracted", class: "credit" });
      return "ok" as const;
    };
    const tipo = classify(meta.subject, "");
    // "Seu voo foi alterado" pode trazer o voucher junto: o voo ainda precisa ser lido.
    const falaDoVoo =
      ["change", "cancellation", "confirmation"].includes(tipo) || corpoFalaDoVoo(text);
    if (vouchers.length && !falaDoVoo) return await soVoucher();
    if (bodyDecision(text, tipo) === "skip") {
      if (vouchers.length) return await soVoucher();
      await done({ status: "not_booking" });
      return "ok";
    }
    // O dia de Brasília: às 22h daqui, em UTC, já é o dia seguinte.
    const receivedOn = recebidoEm ? todayInBrazil(recebidoEm) : undefined;
    // A leitura é reservada antes da chamada (B4): duas ao mesmo tempo não passam do
    // teto. Sem vaga, o e-mail volta para a fila sem gastar tentativa.
    const naFila = { status: "candidate", attempts: Number(m.attempts ?? 0) };
    const reserva = await reservarLeitura(scan.user_id, origem, agora, admin).catch(
      async (e: unknown) => {
        // Banco fora na hora da reserva: a IA não foi chamada. O e-mail volta para a
        // fila sem gastar tentativa e a rodada para (como parava antes da reserva).
        await done(naFila);
        throw new ReservaIndisponivel(e);
      },
    );
    if (reserva === null) {
      await done(naFila);
      return "ok";
    }
    const r = await extractBookings(
      apiKey,
      entradaDoEmail({ assunto: meta.subject, remetente: meta.from, corpo: text }),
      { allowEmpty: true, receivedOn, prazo },
    );
    await registrarChamadas(scan.user_id, origem, r.chamadas, admin, reserva);
    if (!r.ok) {
      // Chave recusada ou sem crédito: para a varredura em vez de errar cada e-mail. Este
      // volta para a fila, sem gastar tentativa, para a próxima leitura (retomarParadas ou
      // uma busca completa nova).
      if (/chave|créditos/i.test(r.error)) {
        await done(naFila);
        const erro = { status: "error" as const, last_error: r.error.slice(0, 300) };
        return (await mudarEtapa(admin, scan.id, "processing", erro)) ? "stop" : "ok";
      }
      await guardar(dosVouchers);
      await done({ status: "error", error: r.error.slice(0, 300) });
      return "ok";
    }
    const bookings = r.data.bookings.filter((b) => b.flights.length > 0);
    if (!bookings.length) {
      // Lido pela metade e sem voo no começo: não dá para dizer que não é passagem.
      if (r.avisos.includes(AVISO_EMAIL_CORTADO)) {
        await guardar(dosVouchers);
        await done({ status: "error", error: AVISO_EMAIL_CORTADO });
        return "ok";
      }
      if (vouchers.length) return await soVoucher();
      await done({ status: "not_booking", class: classify(meta.subject, text) });
      return "ok";
    }
    await guardar([
      ...bookings.map((b) => comAvisos(draftFromExtraction(b, "email", receivedOn), r.avisos)),
      ...dosVouchers,
    ]);
    await done({ status: "extracted", class: classify(meta.subject, text) });
    return "ok";
  } catch (e) {
    if (e instanceof ReservaIndisponivel) throw e.causa;
    await done({ status: "error", error: (e as Error).message.slice(0, 300) });
    return "ok";
  }
}

/**
 * Avisos do próprio app (coerência com o texto, aeroporto fora das listas) vão
 * para as observações do rascunho, onde o dono os vê antes de importar. O texto
 * livre do modelo (warnings) fica de fora: pode vir de texto injetado no e-mail.
 */
function comAvisos<T extends { notes: string }>(draft: T, avisos: string[]): T {
  if (!avisos.length) return draft;
  return { ...draft, notes: [draft.notes, ...avisos].filter(Boolean).join("\n") };
}

/** Agendador: avança as varreduras em andamento de todos, dentro do prazo. */
export async function advanceRunningScans(
  admin: SupabaseClient,
  deadline: number,
  f: typeof fetch = fetch,
): Promise<{ advanced: number }> {
  const { data, error } = await admin
    .from("mail_scans")
    .select(SCAN_COLS)
    .in("status", RUNNING_STATUSES)
    .order("updated_at")
    .limit(5);
  if (error) throw new Error(`mail_scans: ${error.message}`);
  let advanced = 0;
  for (const s of (data ?? []) as ScanRow[]) {
    if (Date.now() >= deadline) break;
    try {
      await advanceScan(admin, s, deadline, f);
      advanced++;
    } catch (e) {
      // Erro de uma varredura não para as outras; tenta de novo no próximo tick.
      await registrarFalha("agendador:gmail-busca", e);
    }
  }
  return { advanced };
}
