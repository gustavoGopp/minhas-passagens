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
  listHistory,
  listMessageIds,
  recentQueries,
  scanQueries,
} from "./gmail";
import { gmailProfile, OAuthError, refreshAccessToken } from "./google-oauth";
import { conferenciaDevida, idsRecentes } from "./conferencia";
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
const NA_FILA = ["listed", "candidate", "processing"];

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
async function mudarEtapa(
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

async function accessToken(admin: SupabaseClient, userId: string, f: typeof fetch) {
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

/** A conferência da noite só começa cada página se sobrar isto para a leitura de sempre. */
const FOLGA_DA_LEITURA_MS = 5_000;

/** Intervalo da sincronização contínua. */
export const SYNC_EVERY_MINUTES = 30;

/**
 * Sincronização contínua (agendador): para cada conta com a leitura automática
 * ligada, lê o histórico desde o último `history_id` e põe os e-mails novos numa
 * varredura do tipo "sync" (mesmo pré-filtro e extração, sem pedir confirmação).
 * Histórico expirado (404): refaz a busca dos últimos 30 dias.
 */
export async function syncAccounts(
  admin: SupabaseClient,
  now: string,
  deadline: number,
  f: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<{ synced: number; found: number }> {
  if (!googleClient()) return { synced: 0, found: 0 };
  const cutoff = new Date(Date.parse(now) - SYNC_EVERY_MINUTES * 60_000).toISOString();
  const { data, error } = await admin
    .from("mail_accounts")
    .select("user_id, history_id, last_sync_at, conferida_em")
    .eq("status", "active")
    .eq("auto_sync", true)
    .order("last_sync_at", { ascending: true, nullsFirst: true })
    .limit(5);
  if (error) throw new Error(`mail_accounts: ${error.message}`);
  let synced = 0;
  let found = 0;
  for (const acc of data ?? []) {
    if (clock() >= deadline) break;
    if (acc.last_sync_at && (acc.last_sync_at as string) > cutoff) continue;
    const userId = acc.user_id as string;
    const current = await latestScan(admin, userId);
    const andando = current && ACTIVE_STATUSES.includes(current.status) ? current : null;
    // A busca completa espera a confirmação do custo: nela não entra nada sozinho.
    if (andando && andando.kind !== "sync") continue;
    try {
      const token = await accessToken(admin, userId, f);
      const ids = new Set<string>();
      // Antes do histórico: o que chegar durante a conferência vem nele, e não conta como esquecido.
      const ultimaConferencia = acc.conferida_em as string | null;
      const devida =
        conferenciaDevida(ultimaConferencia, now) ||
        (await buscaCompletaFalhouDepois(admin, userId, ultimaConferencia));
      const conferidos = devida
        ? await idsRecentes(
            token,
            f,
            undefined,
            () => clock() >= deadline - FOLGA_DA_LEITURA_MS,
          ).catch(async (e) => {
            await registrarFalha("agendador:conferencia-da-noite", e);
            return null;
          })
        : null;
      let historyId = (acc.history_id as string | null) ?? null;
      try {
        if (!historyId) throw new GmailError(404, "sem history_id");
        let page: string | null = null;
        let pages = 0;
        do {
          const r = await listHistory(token, historyId, page, f);
          r.ids.forEach((id) => ids.add(id));
          page = r.nextPageToken;
          if (r.historyId) historyId = r.historyId;
        } while (page && ++pages < 5);
      } catch (e) {
        if (!(e instanceof GmailError) || e.status !== 404) throw e;
        // O marcador novo é lido antes da busca: o que chegar durante ela vem na próxima.
        historyId = (await gmailProfile(token, f)).historyId || null;
        (await idsRecentes(token, f, 30, () => clock() >= deadline)).forEach((id) => ids.add(id));
      }
      const esquecidos = await unseen(
        admin,
        userId,
        (conferidos ?? []).filter((id) => !ids.has(id)),
      );
      if (esquecidos.length) {
        esquecidos.forEach((id) => ids.add(id));
        await registrarFalha(
          "agendador:conferencia-da-noite",
          `${esquecidos.length} e-mail(s) tinham ficado sem leitura e entraram na fila`,
        );
      }
      // Só o que ainda não foi visto (varreduras anteriores) entra na fila.
      const fresh = await unseen(admin, userId, [...ids]);
      if (fresh.length) {
        const scanId = andando?.id ?? (await novaSincronizacao(admin, userId));
        const { error: e2 } = await admin.from("mail_messages").upsert(
          fresh.map((id) => ({
            user_id: userId,
            scan_id: scanId,
            provider_message_id: id,
            status: "listed",
          })),
          { onConflict: "user_id,provider_message_id", ignoreDuplicates: true },
        );
        if (e2) throw new Error(`mail_messages: ${e2.message}`);
        if (andando) await incluirNaFila(admin, userId, andando.id, fresh);
        found += fresh.length;
      }
      found += await retomarParadas(admin, userId, now);
      if (conferidos) found += await soltarPresos(admin, userId, conferidos);
      exigir(
        await admin
          .from("mail_accounts")
          .update({
            last_sync_at: now,
            last_sync_ok_at: now,
            ...(conferidos ? { conferida_em: now } : {}),
            ...(historyId ? { history_id: historyId } : {}),
            last_error: null,
          })
          .eq("user_id", userId),
        "mail_accounts",
      );
      synced++;
    } catch (e) {
      await registrarFalha("agendador:gmail-sincronizacao", e);
      const marca = await admin
        .from("mail_accounts")
        .update({ last_sync_at: now, last_error: (e as Error).message.slice(0, 300) })
        .eq("user_id", userId);
      if (marca.error) await registrarFalha("agendador:gmail-sincronizacao", marca.error);
    }
  }
  return { synced, found };
}

/** Espera antes de retomar: chave recusada ou sem crédito não vira uma tentativa por rodada. */
const RETOMAR_DEPOIS_DE_MS = 3 * 3600_000;

/**
 * E-mails que ficaram na fila de uma leitura automática que já parou (erro no meio) passam
 * para a leitura em andamento, ou para uma nova. Fora disso: a busca completa (só anda com o
 * custo confirmado), a leitura cancelada pela pessoa e a que parou há pouco.
 */
async function retomarParadas(admin: SupabaseClient, userId: string, now: string): Promise<number> {
  const scans = () => admin.from("mail_scans").select("id").eq("user_id", userId);
  const limite = new Date(Date.parse(now) - RETOMAR_DEPOIS_DE_MS).toISOString();
  const fora = new Set<string>();
  for (const { data, error } of await Promise.all([
    scans().eq("kind", "full"),
    scans().in("status", ["cancelled", ...ACTIVE_STATUSES]),
    scans().gte("updated_at", limite),
  ])) {
    if (error) throw new Error(`mail_scans: ${error.message}`);
    for (const s of data ?? []) fora.add(s.id as string);
  }
  const deFora = `(${[...fora].join(",")})`;
  const conta = admin
    .from("mail_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("status", NA_FILA);
  const { count, error } = await (fora.size ? conta.not("scan_id", "in", deFora) : conta);
  if (error) throw new Error(`mail_messages: ${error.message}`);
  if (!count) return 0;

  const atual = await latestScan(admin, userId);
  const andando = atual && ACTIVE_STATUSES.includes(atual.status) ? atual : null;
  if (andando && andando.kind !== "sync") return 0;
  const destino = andando?.id ?? (await novaSincronizacao(admin, userId));
  const muda = admin
    .from("mail_messages")
    .update({ scan_id: destino })
    .eq("user_id", userId)
    .in("status", NA_FILA);
  exigir(await (fora.size ? muda.not("scan_id", "in", deFora) : muda), "mail_messages");
  await mudarEtapa(admin, destino, "processing", { status: "filtering" });
  return count;
}

/**
 * A busca completa leva junto a fila da leitura automática. Se falha, a conferência não
 * espera a madrugada: os e-mails recentes ficariam presos com o app dizendo que leu tudo.
 */
async function buscaCompletaFalhouDepois(
  admin: SupabaseClient,
  userId: string,
  ultima: string | null,
): Promise<boolean> {
  if (!ultima) return false;
  const { data, error } = await admin
    .from("mail_scans")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "full")
    .eq("status", "error")
    .gt("updated_at", ultima)
    .limit(1);
  if (error) throw new Error(`mail_scans: ${error.message}`);
  return Boolean(data?.length);
}

/**
 * E-mails da última semana que ficaram na fila de uma busca completa parada, ou de uma
 * leitura cancelada, voltam para a leitura automática, que os leria de qualquer jeito. Os
 * antigos ficam: a busca completa só anda com o custo confirmado. A leitura automática que
 * parou com erro é de `retomarParadas`, que espera antes de tentar de novo.
 */
async function soltarPresos(
  admin: SupabaseClient,
  userId: string,
  recentes: string[],
): Promise<number> {
  const { data, error } = await admin
    .from("mail_scans")
    .select("id, kind, status")
    .eq("user_id", userId)
    .in("status", ["error", "cancelled"]);
  if (error) throw new Error(`mail_scans: ${error.message}`);
  const paradas = (data ?? [])
    .filter((s) => s.kind === "full" || s.status === "cancelled")
    .map((s) => s.id as string);
  if (!paradas.length) return 0;
  const presos: string[] = [];
  for (let i = 0; i < recentes.length; i += 200) {
    const r = await admin
      .from("mail_messages")
      .select("id")
      .eq("user_id", userId)
      .in("status", NA_FILA)
      .in("scan_id", paradas)
      .in("provider_message_id", recentes.slice(i, i + 200));
    if (r.error) throw new Error(`mail_messages: ${r.error.message}`);
    presos.push(...(r.data ?? []).map((m) => m.id as string));
  }
  if (!presos.length) return 0;
  const atual = await latestScan(admin, userId);
  const andando = atual && ACTIVE_STATUSES.includes(atual.status) ? atual : null;
  if (andando && andando.kind !== "sync") return 0;
  const destino = andando?.id ?? (await novaSincronizacao(admin, userId));
  for (let i = 0; i < presos.length; i += 200)
    exigir(
      await admin
        .from("mail_messages")
        .update({ scan_id: destino })
        .eq("user_id", userId)
        .in("id", presos.slice(i, i + 200)),
      "mail_messages",
    );
  await mudarEtapa(admin, destino, "processing", { status: "filtering" });
  return presos.length;
}

/**
 * Os e-mails novos entraram numa leitura que já andava. Se ela ia na etapa da IA, volta a
 * filtrar. Se acabou ou foi cancelada enquanto o app falava com o Gmail, fica como está e os
 * novos ganham outra. Se virou a busca completa, seguem nela.
 */
async function incluirNaFila(
  admin: SupabaseClient,
  userId: string,
  scanId: string,
  novos: string[],
): Promise<void> {
  if (await mudarEtapa(admin, scanId, "processing", { status: "filtering" })) return;
  const { data, error } = await admin
    .from("mail_scans")
    .select("status")
    .eq("id", scanId)
    .maybeSingle();
  if (error) throw new Error(`mail_scans: ${error.message}`);
  if (data && ACTIVE_STATUSES.includes(data.status as ScanStatus)) return;
  const outra = await novaSincronizacao(admin, userId);
  for (let i = 0; i < novos.length; i += 200)
    exigir(
      await admin
        .from("mail_messages")
        .update({ scan_id: outra })
        .eq("user_id", userId)
        .eq("scan_id", scanId)
        .eq("status", "listed")
        .in("provider_message_id", novos.slice(i, i + 200)),
      "mail_messages",
    );
}

async function novaSincronizacao(admin: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await admin
    .from("mail_scans")
    .insert({ user_id: userId, kind: "sync", status: "filtering" })
    .select("id")
    .single();
  if (error || !data) throw new Error(`mail_scans: ${error?.message}`);
  return data.id as string;
}

async function unseen(admin: SupabaseClient, userId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("mail_messages")
      .select("provider_message_id")
      .eq("user_id", userId)
      .in("provider_message_id", ids.slice(i, i + 200));
    if (error) throw new Error(`mail_messages: ${error.message}`);
    for (const r of data ?? []) seen.add(r.provider_message_id as string);
  }
  return ids.filter((id) => !seen.has(id));
}

/** Aviso "Passagens novas no Gmail" (um por sincronização que achou algo). */
export function syncFoundEvent(scanId: string, count: number) {
  return {
    key: `mail-sync:${scanId}`,
    title: "Passagens novas no Gmail",
    body: `Encontramos ${count} passagem(ns) nova(s) no seu e-mail. Confira e importe.`,
    path: "/app/passagens/importar",
    urgent: false,
  };
}
