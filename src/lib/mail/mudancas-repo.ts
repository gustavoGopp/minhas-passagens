import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import type { NotifyEvent } from "@/lib/notify/events";
import { rascunhoGuardado, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { listTrips, ultimasMudancas } from "@/lib/trips/repo";
import { decideCandidates } from "./dedupe";
import {
  eventoDaMudanca,
  mudancasDeVoo,
  novasParaAvisar,
  type EmailImportado,
  type EmailPendente,
  type MudancaDeVoo,
} from "./mudancas";
import { syncFoundEvent } from "./scan";

type Viagens = { bookings: BookingRow[]; flights: FlightRow[] };
type Achado = EmailPendente & { criadoEm: string };

/** Sem os tipos do banco, o vínculo pode vir como lista ou como uma linha só. */
function classeDe(mensagem: unknown): string | null {
  const linha = Array.isArray(mensagem) ? mensagem[0] : mensagem;
  return (linha as { class?: string | null } | null)?.class ?? null;
}

/** O que a pessoa ainda não conferiu na importação do Gmail. */
async function pendentes(client: SupabaseClient, userId: string): Promise<Achado[]> {
  const { data, error } = await client
    .from("import_candidates")
    .select("id, received_at, created_at, draft, mail_messages(class)")
    .eq("user_id", userId)
    .eq("status", "pending");
  if (error) throw new Error(`import_candidates: ${error.message}`);
  return (data ?? []).map((c) => ({
    id: String(c.id),
    receivedAt: String(c.received_at ?? ""),
    criadoEm: String(c.created_at),
    draft: rascunhoGuardado(c.draft),
    classe: classeDe(c.mail_messages),
  }));
}

/** Os e-mails que a pessoa já importou, para um aviso mais velho não voltar atrás. */
async function jaImportados(client: SupabaseClient, userId: string): Promise<EmailImportado[]> {
  const { data, error } = await client
    .from("import_candidates")
    .select("booking_id, received_at, draft")
    .eq("user_id", userId)
    .eq("status", "imported")
    .not("booking_id", "is", null)
    .not("received_at", "is", null)
    .order("received_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`import_candidates: ${error.message}`);
  return (data ?? []).map((c) => ({
    bookingId: String(c.booking_id),
    receivedAt: String(c.received_at),
    rotas: rascunhoGuardado(c.draft).legs.map((l) => `${l.origin} → ${l.destination}`),
  }));
}

/** A mesma decisão da tela de importar, com todos os e-mails pendentes de uma vez. */
async function decidir(
  client: SupabaseClient,
  userId: string,
  candidates: Achado[],
  viagens: Viagens,
  now: string,
) {
  const [alteradaEm, importados] = await Promise.all([
    ultimasMudancas(userId, client),
    jaImportados(client, userId),
  ]);
  const decisions = decideCandidates({ candidates, ...viagens, alteradaEm });
  return {
    decisions,
    mudancas: mudancasDeVoo({ decisions, candidates, ...viagens, alteradaEm, importados, now }),
  };
}

/** Voos cadastrados que um e-mail pendente diz que mudaram, para "Precisa de você". */
export async function mudancasPendentes(
  client: SupabaseClient,
  userId: string,
  viagens: Viagens,
  now: string,
): Promise<MudancaDeVoo[]> {
  const candidates = await pendentes(client, userId);
  if (!candidates.length) return [];
  return (await decidir(client, userId, candidates, viagens, now)).mudancas;
}

const desde = (dias: number, now: string) =>
  new Date(Date.parse(now) - dias * 86_400_000).toISOString();

/**
 * Avisos do que a leitura automática achou nos últimos 2 dias, por pessoa: um por voo que
 * mudou ou foi cancelado e um "Passagens novas no Gmail" por leitura terminada. A mudança
 * não espera a leitura terminar: com a fila no teto do dia, isso levaria dias.
 */
export async function avisosDoGmail(
  admin: SupabaseClient,
  now: string,
): Promise<Map<string, NotifyEvent[]>> {
  const inicio = desde(2, now);
  const [contas, leituras] = await Promise.all([
    admin.from("mail_accounts").select("user_id"),
    admin
      .from("mail_scans")
      .select("id, user_id, created_at")
      .eq("kind", "sync")
      .eq("status", "review")
      .gte("finished_at", inicio)
      .limit(50),
  ]);
  for (const r of [contas, leituras])
    if (r.error) throw new Error(`Falha ao ler os achados do Gmail: ${r.error.message}`);
  const pessoas = new Set((contas.data ?? []).map((c) => String(c.user_id)));
  const avisos = new Map<string, NotifyEvent[]>();
  for (const userId of pessoas) {
    // Falha de uma pessoa não tira o aviso das outras.
    try {
      const candidates = await pendentes(admin, userId);
      if (!candidates.some((c) => Date.parse(c.criadoEm) >= Date.parse(inicio))) continue;
      const viagens = await listTrips(userId, admin);
      const { decisions, mudancas } = await decidir(admin, userId, candidates, viagens, now);
      const criadoEm = new Map(candidates.map((c) => [c.id, Date.parse(c.criadoEm)]));
      const depoisDe = (id: string, quando: string) =>
        (criadoEm.get(id) ?? 0) >= Date.parse(quando);
      const novas = novasParaAvisar(decisions, mudancas);
      const daPessoa = (leituras.data ?? []).filter((l) => String(l.user_id) === userId);
      avisos.set(userId, [
        ...mudancas.filter((m) => m.emails.some((id) => depoisDe(id, inicio))).map(eventoDaMudanca),
        ...daPessoa.flatMap((l) => {
          const n = novas.filter((id) => depoisDe(id, String(l.created_at))).length;
          return n ? [syncFoundEvent(String(l.id), n)] : [];
        }),
      ]);
    } catch (e) {
      await registrarFalha("agendador:gmail-avisos", e);
    }
  }
  return avisos;
}
