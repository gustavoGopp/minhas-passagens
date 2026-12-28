import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import { MAX_ATTEMPTS, type AttemptState } from "@/lib/notify/delivery";
import type { NotifyEvent } from "@/lib/notify/events";
import type { Profile } from "@/lib/profiles/repo";
import { avisoDasPessoas, type PrecosDaPessoa } from "@/lib/pessoas/aviso";
import { utcToLocal } from "@/lib/trips/time";
import { avisoDosPrecos, type PrecosDoMonitor, type PriceAlertItem, type Signal } from "./alerts";
import { lerLinhaDoMonitor } from "./linha";
import { datasComOnibus, type TrechoDeOnibus } from "./onibus-no-dia";
import { performCheck } from "./repo";

/** Monitores por tick: cada checagem faz ~1 requisição por data-alvo. */
export const MONITORS_PER_TICK = 5;

/** Se a checagem quebrar no meio, o monitor volta a ficar vencido depois disto. */
export const CLAIM_MINUTES = 30;

/**
 * Roda as checagens vencidas (next_check_at <= agora), em lote. Cada monitor é
 * reservado antes (update condicional), então dois ticks não checam o mesmo e uma
 * falha no meio não o deixa vencido para sempre. Para de começar checagens novas
 * quando `deadline` (epoch ms) passa, para o tick não estourar o tempo da função.
 */
export async function runDueMonitors(
  admin: SupabaseClient,
  now: string,
  limit = MONITORS_PER_TICK,
  deadline = Number.POSITIVE_INFINITY,
  clock: () => number = Date.now,
) {
  const { data, error } = await admin
    .from("price_monitors")
    .select(
      "id, user_id, name, kind, origin, destination, rule, horizon_weeks, target_cents, margin_cents, margin_pct, airlines, allow_connections, max_duration_min, frequency, provider, active, next_check_at, last_checked_at, last_error, created_at, para",
    )
    .eq("active", true)
    .lte("next_check_at", now)
    .order("next_check_at")
    .limit(limit);
  if (error) throw new Error(error.message);
  // Linhas ainda sem conferência: cada uma é lida dentro do laço, depois de reservada,
  // para que uma linha fora do formato não volte a cada tick nem trave as outras.
  const monitors = data ?? [];
  if (!monitors.length) return { checked: 0, failed: 0, skipped: 0 };

  const userIds = [...new Set(monitors.map((m) => m.user_id))];
  const { data: profiles } = await admin.from("profiles").select("*").in("id", userIds);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p as Profile]));

  let checked = 0;
  let failed = 0;
  let skipped = 0;
  for (const raw of monitors) {
    if (clock() > deadline) {
      skipped++;
      continue; // fica para o próximo tick
    }
    if (!(await claimMonitor(admin, raw.id, now))) continue;
    try {
      const m = lerLinhaDoMonitor(raw);
      const r = await performCheck(admin, m, byId.get(m.user_id) ?? null, now);
      if (r.ok) checked++;
      else failed++;
    } catch (e) {
      failed++;
      await registrarFalha("agendador:checagem-de-preco", e);
    }
  }
  return { checked, failed, skipped };
}

/** Reserva o monitor: só quem conseguir mover next_check_at para a frente checa. */
export async function claimMonitor(admin: SupabaseClient, id: string, now: string) {
  const until = new Date(Date.parse(now) + CLAIM_MINUTES * 60_000).toISOString();
  const { data, error } = await admin
    .from("price_monitors")
    .update({ next_check_at: until })
    .eq("id", id)
    .lte("next_check_at", now)
    .select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

export interface PendingPriceEvent {
  userId: string;
  alertIds: string[];
  /** Os mesmos alertas, com o carimbo da última tentativa em que cada um foi. */
  alertas: { id: string; tentadoEm: string | null }[];
  /** Alerta que dá a chave do aviso no registro. */
  alertaDaChave: string;
  /** Outro monitor da pessoa checa logo: espera, para a manhã virar uma mensagem só. */
  espera: boolean;
  /** Data do voo já passou: marca como resolvido sem enviar. */
  expired: boolean;
  /** Tentativas anteriores (canais que falharam), para a espera crescente. */
  attempt?: AttemptState;
  event: NotifyEvent;
}

const trechoDoMonitorSchema = z
  .object({
    origin: z.string(),
    destination: z.string(),
    allow_connections: z.boolean(),
    para: z.string().nullable(),
    active: z.boolean(),
    target_cents: z.number(),
  })
  .nullable();

type LinhaDeAlerta = Record<string, unknown>;

/** Quanto a fila espera, no máximo, pelos outros monitores da manhã (eles saem das 7h às 7h24). */
export const ESPERA_DA_MANHA_MIN = 40;
/** Monitor que checa até aqui ainda entra na mesma mensagem. */
const LOGO_MIN = 30;

/**
 * A fila de quem usa o app e a das outras pessoas dele são duas mensagens (aba Pessoas,
 * exemplo 6), e uma não espera a outra.
 */
const filaDe = (userId: string, para: unknown) => `${userId}|${para == null ? "minha" : "outros"}`;
const paraDoAlerta = (l: LinhaDeAlerta) =>
  trechoDoMonitorSchema.safeParse(l.price_monitors).data?.para ?? null;

/** As filas que têm outro monitor para checar agora ou daqui a pouco. */
async function comChecagemLogo(
  admin: SupabaseClient,
  pessoas: string[],
  now: string,
): Promise<Set<string>> {
  if (!pessoas.length) return new Set();
  const { data, error } = await admin
    .from("price_monitors")
    .select("user_id, para")
    .in("user_id", pessoas)
    .eq("active", true)
    .lte("next_check_at", new Date(Date.parse(now) + LOGO_MIN * 60_000).toISOString());
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((m) => filaDe(String(m.user_id), m.para)));
}

function agrupar(linhas: LinhaDeAlerta[], chaveDe: (l: LinhaDeAlerta) => string) {
  const grupos = new Map<string, LinhaDeAlerta[]>();
  for (const l of linhas) {
    const k = chaveDe(l);
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  return grupos;
}

const observacaoDoAvisoSchema = z.object({
  monitor_id: z.string(),
  departs_local: z.string(),
  price_cents: z.coerce.number(),
  observed_at: z.string(),
  provider: z.string(),
});
const chaveDoPreco = (l: LinhaDeAlerta, visto: unknown) =>
  [
    l.monitor_id,
    String(l.departs_local).slice(0, 16).replace(" ", "T"),
    Number(l.price_cents),
    Date.parse(String(visto)),
  ].join("|");

/**
 * O Google viu o preço de cada aviso? O aviso não guarda a fonte: ela está no preço gravado
 * junto, na mesma hora. Sem achar esse preço, undefined, e o aviso não diz nada. Nunca lança:
 * sem saber a fonte, o aviso sai do mesmo jeito.
 */
async function quemViu(
  admin: SupabaseClient,
  alertas: LinhaDeAlerta[],
): Promise<(l: LinhaDeAlerta) => boolean | undefined> {
  if (!alertas.length) return () => undefined;
  const unicos = (campo: string) => [...new Set(alertas.map((l) => String(l[campo])))];
  try {
    const { data, error } = await admin
      .from("price_observations")
      .select("monitor_id, departs_local, price_cents, observed_at, provider")
      .in("monitor_id", unicos("monitor_id"))
      .in("flight_date", unicos("flight_date"))
      .in("price_cents", unicos("price_cents"))
      .in("observed_at", unicos("created_at"))
      .limit(1000);
    if (error) throw new Error(error.message);
    const fontes = new Map(
      z
        .array(observacaoDoAvisoSchema)
        .parse(data ?? [])
        .map((o) => [chaveDoPreco(o, o.observed_at), o.provider === "serpapi"]),
    );
    return (l) => fontes.get(chaveDoPreco(l, l.created_at));
  } catch (e) {
    await registrarFalha("precos:fonte-do-aviso", e);
    return () => undefined;
  }
}

/** O que ainda vale do monitor: o aviso mais recente de cada data que não passou. */
function doMonitor(
  monitorId: string,
  rows: LinhaDeAlerta[],
  today: string,
  daRotina: boolean,
  confirmado: (l: LinhaDeAlerta) => boolean | undefined,
): (PrecosDoMonitor & { para: string | null }) | null {
  // Monitor apagado ou fora do formato: o aviso é encerrado sem envio.
  const lido = trechoDoMonitorSchema.safeParse(rows[0].price_monitors);
  if (!lido.success || !lido.data) return null;
  // Já comprada para a outra pessoa: o preço que estava na fila não interessa mais.
  const { para, active, target_cents: teto } = lido.data;
  if (para !== null && !active) return null;
  const rota = {
    id: monitorId,
    origin: lido.data.origin.trim(),
    destination: lido.data.destination.trim(),
    conexoes: lido.data.allow_connections,
    daRotina,
  };
  const latest = new Map(rows.map((r) => [r.flight_date as string, r]));
  const items = [...latest.values()]
    .filter((r) => (r.flight_date as string) >= today)
    // O teto pode ter baixado com o aviso na fila.
    .filter((r) => para === null || Number(r.price_cents) <= teto)
    .map((r): PriceAlertItem => ({
      date: r.flight_date as string,
      signals: r.signals as Signal[],
      confirmado: confirmado(r),
      offer: {
        date: r.flight_date as string,
        time: String(r.departs_local).slice(11, 16),
        origin: rota.origin,
        destination: rota.destination,
        airline: r.airline as string,
        flightNumber: (r.flight_number as string | null) ?? null,
        priceCents: Number(r.price_cents),
        currency: "BRL",
        transfers: 0,
        durationMin: null,
        foundAt: null,
        bookingUrl: (r.booking_url as string | null) ?? null,
      },
    }));
  return items.length ? { rota, items, para } : null;
}

/** As tentativas que as linhas já tiveram, para a espera crescente. */
function tentativas(rows: LinhaDeAlerta[]): AttemptState | undefined {
  const attempts = Math.max(0, ...rows.map((r) => Number(r.attempts ?? 0)));
  if (!attempts) return undefined;
  const ultima = rows
    .map((r) => r.last_attempt_at as string | null)
    .filter((v): v is string => Boolean(v))
    .sort()
    .pop();
  return { status: "failed", attempts, last_attempt_at: ultima ?? null };
}

/**
 * Avisos de preço ainda não enviados, numa mensagem só por fila (exemplo 3, aprovado pelo dono
 * em 26/12/2026: três preços na mesma manhã, em monitores diferentes, são uma mensagem).
 */
export async function pendingPriceEvents(
  admin: SupabaseClient,
  now: string,
  timeZoneOf: (userId: string) => string,
  /** Trechos da própria pessoa (nunca de outra), para o destaque "você tem ônibus nesse dia". */
  trechosDe: (userId: string) => TrechoDeOnibus[] = () => [],
  /** Os monitores da ida e da volta de toda semana da pessoa. */
  rotinaDaPessoa: (userId: string) => ReadonlySet<string> = () => new Set(),
): Promise<PendingPriceEvent[]> {
  // A leitura de reserva sem booking_url (app publicado antes da migração) saiu:
  // desde a etapa 2b a migração sempre roda antes da publicação.
  const { data, error } = await admin
    .from("price_alerts")
    .select(
      "id, monitor_id, user_id, flight_date, departs_local, airline, flight_number, price_cents, signals, attempts, last_attempt_at, created_at, booking_url, price_monitors(origin, destination, allow_connections, para, active, target_cents)",
    )
    .is("sent_at", null)
    .order("flight_date")
    .order("created_at")
    .order("id")
    .limit(200);
  if (error) throw new Error(error.message);
  const filas = agrupar(data ?? [], (l) => filaDe(String(l.user_id), paraDoAlerta(l)));
  const donos = [...new Set((data ?? []).map((l) => String(l.user_id)))];
  const [checaLogo, confirmado] = await Promise.all([
    comChecagemLogo(admin, donos, now),
    quemViu(admin, data ?? []),
  ]);

  const out: PendingPriceEvent[] = [];
  for (const [fila, daFila] of filas) {
    const userId = String(daFila[0].user_id);
    const today = utcToLocal(now, timeZoneOf(userId)).slice(0, 10);
    const comum = (rows: LinhaDeAlerta[]) => ({
      userId,
      alertIds: rows.map((r) => r.id as string),
      alertas: rows.map((r) => ({
        id: r.id as string,
        tentadoEm: (r.last_attempt_at as string | null) ?? null,
      })),
      alertaDaChave: donoDaChave(rows),
    });
    const daRotina = rotinaDaPessoa(userId);
    const vivas: LinhaDeAlerta[] = [];
    const precos: PrecosDoMonitor[] = [];
    const dosOutros: PrecosDaPessoa[] = [];
    for (const [monitorId, rows] of agrupar(daFila, (l) => String(l.monitor_id))) {
      const vale = doMonitor(monitorId, rows, today, daRotina.has(monitorId), confirmado);
      if (vale) {
        vivas.push(...rows);
        const { para, ...preco } = vale;
        if (para === null) precos.push(preco);
        else dosOutros.push({ ...preco, para });
      } else
        out.push({ ...comum(rows), espera: false, expired: true, event: emptyEvent(monitorId) });
    }
    if (!vivas.length) continue;
    const grupo = comum(vivas);
    const attempt = tentativas(vivas);
    const maisVelho = Math.min(...vivas.map((r) => Date.parse(String(r.created_at))));
    const onibus = trechosDe(userId);
    out.push({
      ...grupo,
      espera:
        !vivas.some((r) => r.last_attempt_at) &&
        checaLogo.has(fila) &&
        Date.parse(now) - maisVelho < ESPERA_DA_MANHA_MIN * 60_000,
      expired: false,
      attempt,
      event: {
        key: `price:${grupo.alertaDaChave}`,
        ...(dosOutros.length
          ? avisoDasPessoas(dosOutros)
          : avisoDosPrecos(precos, (rota) => datasComOnibus(onibus, rota, now))),
        urgent: false,
      },
    });
  }
  return out;
}

/**
 * Alerta que dá a chave do aviso: quem já foi numa tentativa vem primeiro; depois o mais
 * antigo, com o id como desempate. Assim um alerta novo, mesmo com voo mais cedo, não
 * troca a chave de um aviso que já saiu (o que faria ele sair de novo).
 */
function donoDaChave(rows: LinhaDeAlerta[]): string {
  const criado = (r: LinhaDeAlerta) => Date.parse(String(r.created_at ?? "")) || 0;
  const primeiro = [...rows].sort(
    (a, b) =>
      Number(!a.last_attempt_at) - Number(!b.last_attempt_at) ||
      criado(a) - criado(b) ||
      String(a.id).localeCompare(String(b.id)),
  )[0];
  return String(primeiro.id);
}

/**
 * Carimba os alertas com a hora da tentativa, antes de o aviso sair. O registro do aviso
 * guarda a mesma hora: é assim que se sabe depois quais alertas foram naquele aviso.
 */
export async function carimbarTentativa(admin: SupabaseClient, ids: string[], now: string) {
  const { error } = await admin
    .from("price_alerts")
    .update({ last_attempt_at: now })
    .in("id", ids)
    .is("sent_at", null);
  if (error) throw new Error(`price_alerts: ${error.message}`);
}

function emptyEvent(monitorId: string): NotifyEvent {
  return { key: `price-expired:${monitorId}`, title: "", body: "", path: "", urgent: false };
}

/** Marca avisos de preço como enviados (ou resolvidos). */
export async function markPriceAlertsSent(
  admin: SupabaseClient,
  ids: string[],
  channels: string[],
  now: string,
) {
  const { error } = await admin
    .from("price_alerts")
    .update({ sent_at: now, channels, last_error: null })
    .in("id", ids);
  if (error) throw new Error(`price_alerts: ${error.message}`);
}

/**
 * Registra uma tentativa sem entrega. Depois de MAX_ATTEMPTS (ou sem canal, com
 * `resolve`), o aviso é encerrado com `sent_at` e canais vazios, e o motivo fica em last_error.
 */
export async function markPriceAlertsFailed(
  admin: SupabaseClient,
  ids: string[],
  prev: AttemptState | undefined,
  error: string,
  now: string,
  resolve: boolean,
) {
  const attempts = (prev?.attempts ?? 0) + (resolve ? 0 : 1);
  const giveUp = resolve || attempts >= MAX_ATTEMPTS;
  const res = await admin
    .from("price_alerts")
    .update({
      attempts,
      last_error: error.slice(0, 300),
      last_attempt_at: now,
      ...(giveUp ? { sent_at: now, channels: [] } : {}),
    })
    .in("id", ids);
  if (res.error) throw new Error(`price_alerts: ${res.error.message}`);
}
