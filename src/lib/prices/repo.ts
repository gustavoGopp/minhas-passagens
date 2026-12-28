import { isDeepStrictEqual } from "node:util";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exigir } from "@/lib/supabase/exigir";
import { airportTimeZone } from "@/lib/airports";
import { registrarFalha } from "@/lib/falhas";
import { holidaysAround, overridesFromRows, type HolidayEvent } from "@/lib/holidays";
import { getDecryptedKeyWith } from "@/lib/integrations/repo";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { holidayPreferences, type Profile } from "@/lib/profiles/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Rotina } from "@/lib/semanas/semanas";
import { utcToLocal } from "@/lib/trips/time";
import {
  alvosBuscaveis,
  anotarBuscasPorData,
  ESPERA_DA_BUSCA_POR_DATA_MS,
  rodarGoogleDoDia,
  type DataEscolhida,
} from "./calendario-piloto";
import {
  erroDaChecagemInteira,
  runCheck,
  type BuscasDoGoogle,
  type CheckResult,
  type Contexto,
} from "./check";
import { contextoDoMonitor } from "./contexto";
import { guardarBuscasPorData } from "./google-do-dia";
import { monthStart } from "./hybrid";
import { getProvider, ProviderAuthError, serpapi, type PriceProvider } from "./providers";
import { nearThreshold } from "./alerts";
import { cuidadoPelaRotina } from "./rotina-no-google";
import { manhaDaRotina, monitoresDaRotina } from "./rotina-no-google-motor";
import { lerLinhaDoMonitor, MONITOR_COLS } from "./linha";
import {
  apagarRepartidas,
  comRepartidas,
  gravarPrecos,
  ofertasRepartidas,
  repartirBusca,
} from "./repartir";
import { nextCheckAt } from "./schedule";
import type { MonitorInput } from "./schema";
import type { MonitorConfig, MonitorKind } from "./types";
import type { PrecoVisto } from "./ultimo-preco";

export interface MonitorRow extends MonitorConfig {
  user_id: string;
  name: string | null;
  kind: MonitorKind;
  active: boolean;
  next_check_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  created_at: string;
  /** 1º dia do feriadão, nos monitores criados por "Monitorar este feriadão". */
  long_weekend: string | null;
  /** De quem é a busca (aba Pessoas); null, de quem usa o app. */
  para: string | null;
  /** O toque em "Já comprei", nas buscas de outras pessoas. */
  comprada_em: string | null;
}

export interface CheckRow {
  id: string;
  monitor_id: string;
  provider: string;
  checked_at: string;
  target_dates: number;
  dates_with_data: number;
  dates_in_window: number;
  dates_matched: number;
  requests: number;
  failed: number;
  min_price_cents: number | null;
  min_near_holiday: boolean;
  error: string | null;
}

export interface ObservationView {
  check_id: string | null;
  flight_date: string;
  departs_local: string;
  airline: string;
  flight_number: string | null;
  price_cents: number;
  transfers: number;
  duration_min: number | null;
  near_holiday: boolean;
  observed_at: string;
  booking_url: string | null;
  provider: string;
}

const CHECK_COLS =
  "id, monitor_id, provider, checked_at, target_dates, dates_with_data, dates_in_window, dates_matched, requests, failed, min_price_cents, min_near_holiday, error";

function toRow(r: unknown): MonitorRow {
  return lerLinhaDoMonitor(r);
}

/**
 * As buscas de quem usa o app. As de outras pessoas ficam de fora de tudo o que parte daqui
 * (rotina, teto, economia, Início, conversa): elas têm leitura própria, em `lib/pessoas`.
 */
export async function listMonitors(userId: string): Promise<MonitorRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", userId)
    .is("para", null)
    .order("created_at");
  if (error) throw new Error(`Falha ao listar monitores: ${error.message}`);
  return (data ?? []).map(toRow);
}

export async function getMonitor(userId: string, id: string): Promise<MonitorRow | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler o monitor: ${error.message}`);
  return data ? toRow(data) : null;
}

/** Últimas checagens dos monitores (mais recentes primeiro). */
export async function listChecks(
  userId: string,
  monitorIds: string[],
  sinceDays = 60,
): Promise<CheckRow[]> {
  if (!monitorIds.length) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_checks")
    .select(CHECK_COLS)
    .eq("user_id", userId)
    .in("monitor_id", monitorIds)
    .gte("checked_at", new Date(Date.now() - sinceDays * 86_400_000).toISOString())
    .order("checked_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`Falha ao ler checagens: ${error.message}`);
  return (data ?? []).map((c) => ({
    ...(c as CheckRow),
    min_price_cents: numOrNull(c.min_price_cents),
    min_near_holiday: Boolean(c.min_near_holiday),
  }));
}

/** Os preços de cada checagem, por data (para saber quais ainda interessam à pessoa). */
export async function precosDasChecagens(
  userId: string,
  checkIds: string[],
): Promise<PrecoVisto[]> {
  if (!checkIds.length) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_observations")
    .select("check_id, flight_date, departs_local, airline, price_cents, provider, observed_at")
    .eq("user_id", userId)
    .in("check_id", checkIds)
    .order("price_cents")
    .limit(1000);
  if (error) throw new Error(`Falha ao ler os preços da checagem: ${error.message}`);
  return (data ?? []).map((o) => ({ ...o, price_cents: Number(o.price_cents) }));
}

export async function listObservations(
  userId: string,
  monitorId: string,
  checkId: string,
): Promise<ObservationView[]> {
  const supabase = await createSupabaseServerClient();
  // A leitura de reserva sem booking_url (app publicado antes da migração) saiu:
  // desde a etapa 2b a migração sempre roda antes da publicação.
  const { data, error } = await supabase
    .from("price_observations")
    .select(
      "check_id, flight_date, departs_local, airline, flight_number, price_cents, transfers, duration_min, near_holiday, observed_at, booking_url, provider",
    )
    .eq("user_id", userId)
    .eq("monitor_id", monitorId)
    .eq("check_id", checkId)
    .order("flight_date")
    .order("price_cents");
  if (error) throw new Error(`Falha ao ler observações: ${error.message}`);
  return (data ?? []).map((o) => ({ ...o, price_cents: Number(o.price_cents) }));
}

function numOrNull(v: unknown): number | null {
  return v == null ? null : Number(v);
}

/** O que o formulário diz de um monitor, nas colunas do banco. */
export const colunasDoMonitor = (userId: string, input: MonitorInput) => ({
  user_id: userId,
  name: input.name || null,
  kind: input.kind,
  origin: input.origin,
  destination: input.destination,
  rule: input.rule,
  horizon_weeks: input.horizon_weeks,
  target_cents: input.target_cents,
  margin_cents: input.margin_cents,
  margin_pct: input.margin_pct,
  airlines: input.airlines,
  allow_connections: input.allow_connections,
  max_duration_min: input.max_duration_min,
  frequency: input.frequency,
  provider: input.provider,
  active: input.active,
});

/** Outra rota ou outros dias: o preço já visto não vale para a busca nova. */
export const mudouABusca = (
  antes: Pick<MonitorInput, "origin" | "destination" | "rule">,
  input: MonitorInput,
) =>
  antes.origin !== input.origin ||
  antes.destination !== input.destination ||
  !isDeepStrictEqual(antes.rule, input.rule);

export async function saveMonitor(
  userId: string,
  input: MonitorInput,
  timeZone: string,
  id?: string,
  extra: { long_weekend?: string | null } = {},
): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const row = colunasDoMonitor(userId, input);
  if (id) {
    const antes = await getMonitor(userId, id);
    const outraBusca = antes && mudouABusca(antes, input);
    const { error } = await supabase
      .from("price_monitors")
      .update({
        ...row,
        ...extra,
        // O que a última checagem viu era de outra busca: a nova ainda não aconteceu.
        ...(outraBusca ? { last_checked_at: null } : {}),
        next_check_at: nextCheckAt(input.frequency, new Date().toISOString(), timeZone, id),
      })
      .eq("user_id", userId)
      .eq("id", id);
    if (error) throw new Error(`Falha ao salvar o monitor: ${error.message}`);
    return id;
  }
  // Primeira checagem no próximo ciclo do agendador.
  const { data, error } = await supabase
    .from("price_monitors")
    .insert({
      ...row,
      long_weekend: extra.long_weekend ?? null,
      next_check_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error(`Falha ao criar o monitor: ${error.message}`);
  return data.id as string;
}

export async function deleteMonitor(userId: string, id: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("price_monitors")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw new Error(`Falha ao apagar o monitor: ${error.message}`);
}

export async function setMonitorActive(userId: string, id: string, active: boolean) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("price_monitors")
    .update({ active, next_check_at: active ? new Date().toISOString() : null })
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw new Error(`Falha ao atualizar o monitor: ${error.message}`);
}

/** Troca só o preço-alvo; devolve quantos monitores da pessoa mudaram. */
export async function mudarAlvo(userId: string, ids: string[], cents: number): Promise<number> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_monitors")
    .update({ target_cents: cents })
    .eq("user_id", userId)
    .in("id", ids)
    .select("id");
  if (error) throw new Error(`Falha ao mudar o preço-alvo: ${error.message}`);
  return data?.length ?? 0;
}

/** Antecipa a checagem dos monitores ativos de um provedor (ex.: logo após salvar a chave). */
export async function checkMonitorsSoon(userId: string, provider: string) {
  const supabase = await createSupabaseServerClient();
  exigir(
    await supabase
      .from("price_monitors")
      .update({ next_check_at: new Date().toISOString(), last_error: null })
      .eq("user_id", userId)
      // A rotina pergunta ao Google com a chave dele, mas o monitor diz "travelpayouts".
      .in("provider", provider === "serpapi" ? ["serpapi", "travelpayouts"] : [provider])
      .eq("active", true),
    "Falha ao antecipar a checagem dos monitores",
  );
}

/** Feriados do ano corrente e do seguinte: os do perfil e os das cidades da rotina. */
export async function holidaysFor(
  client: SupabaseClient,
  userId: string,
  profile: Profile | null,
  today: string,
): Promise<HolidayEvent[]> {
  const [ajustes, semanais] = await Promise.all([
    client
      .from("holiday_overrides")
      .select("action, date, event_key, name, kind")
      .eq("user_id", userId),
    client
      .from("price_monitors")
      .select(MONITOR_COLS)
      .eq("user_id", userId)
      .eq("active", true)
      .eq("kind", "weekly")
      .is("para", null),
  ]);
  exigir(semanais, "Falha ao ler os monitores da rotina");
  exigir(ajustes, "Falha ao ler os ajustes do calendário");
  // Monitor com regra fora do formato não para a checagem dos outros.
  const rotina: MonitorRow[] = [];
  for (const m of semanais.data ?? []) {
    try {
      rotina.push(toRow(m));
    } catch (e) {
      await registrarFalha("precos:regra-do-monitor", e);
    }
  }
  const prefs = holidayPreferences(profile, lugaresDaRotina(rotina));
  return holidaysAround(today, prefs, overridesFromRows(ajustes.data ?? []));
}

export type PerformResult =
  | { ok: true; result: CheckResult; checkId: string }
  | { ok: false; error: string; needsKey?: boolean };

/**
 * Executa e grava uma checagem: price_checks, price_observations, price_alerts
 * e o próximo horário no monitor. Funciona com o cliente do usuário (RLS) ou
 * com o service role (agendador).
 */
export async function performCheck(
  client: SupabaseClient,
  monitor: MonitorRow,
  profile: Profile | null,
  now = new Date().toISOString(),
  /** "Verificar agora" num trecho da rotina: estas datas são buscadas já. */
  pedidas?: string[],
): Promise<PerformResult> {
  const tz = profile?.timezone ?? "America/Sao_Paulo";
  const today = utcToLocal(now, tz).slice(0, 10);
  const next = nextCheckAt(monitor.frequency, now, tz, monitor.id);

  const finish = async (error: string | null) => {
    exigir(
      await client
        .from("price_monitors")
        .update({ last_checked_at: now, next_check_at: next, last_error: error })
        .eq("id", monitor.id)
        .eq("user_id", monitor.user_id),
      "Falha ao registrar a checagem no monitor",
    );
  };

  const holidays = await holidaysFor(client, monitor.user_id, profile, today);
  const { rotina, ...conhecido } = await contextoDoMonitor(client, monitor, now, today, holidays);
  const daRotina =
    monitor.provider === "travelpayouts" &&
    monitoresDaRotina(rotina).some((m) => m.id === monitor.id);

  // O preço da rotina vem só do Google: a fonte grátis fica de fora (dono, 28/12/2026).
  const fonte = daRotina ? "serpapi" : monitor.provider;
  const apiKey = await getDecryptedKeyWith(client, monitor.user_id, fonte);
  if (!apiKey) {
    const error = daRotina
      ? "Configure a chave do Google (SerpApi) em Ajustes → Chaves."
      : "Configure a chave do provedor em Ajustes → Chaves.";
    await finish(error);
    return { ok: false, error, needsKey: true };
  }

  const google = await googleDoDia(client, monitor, now, holidays, {
    ...conhecido,
    rotina,
    daRotina,
    pedidas,
  });

  // Datas que o Google já respondeu hoje a este monitor ou a outro: entram sem gastar busca.
  const repartidas = await ofertasRepartidas(client, monitor, today, tz);
  const alvos = alvosBuscaveis(monitor, { today, holidays });

  // Quem não tem a chave do Google só conta com a fonte grátis: aí ela segue avisando.
  const soGoogle =
    google.use && !daRotina && rotina
      ? cuidadoPelaRotina(rotina, monitor, today, await tetosDaRotina(client, monitor, rotina))
      : undefined;

  let result: CheckResult;
  try {
    result = await runCheck({
      ...conhecido,
      google: google.use && comRepartidas(google.use, repartidas, alvos),
      googleSkipped: google.skipped,
      soGoogle,
      calendario: google.precos,
      monitor,
      provider: daRotina ? SO_GOOGLE : getProvider(monitor.provider),
      apiKey,
      originTimeZone: airportTimeZone(monitor.origin) ?? "America/Sao_Paulo",
      today,
      now,
      holidays,
    });
  } catch (e) {
    const chaveRecusada = e instanceof ProviderAuthError;
    if (!chaveRecusada) await registrarFalha("precos:fonte", e);
    const error = chaveRecusada
      ? "O provedor recusou a chave. Confira em Ajustes → Chaves."
      : `Falha na consulta: ${(e as Error).message}`.slice(0, 500);
    exigir(
      await client.from("price_checks").insert({
        monitor_id: monitor.id,
        user_id: monitor.user_id,
        provider: monitor.provider,
        checked_at: now,
        error,
      }),
      "Falha ao registrar a checagem",
    );
    await finish(error);
    return { ok: false, error };
  }

  const s = result.summary;
  await anotarBuscasPorData(client, monitor.user_id, google.datas, result.google, s.near_skipped);
  if (s.failed)
    await registrarFalha("precos:fonte", `${s.failed} de ${s.requests} consultas falharam`);
  const erro = google.erro ?? erroDaChecagemInteira(result);
  const base = {
    monitor_id: monitor.id,
    user_id: monitor.user_id,
    provider: s.provider,
    checked_at: now,
    target_dates: s.target_dates,
    dates_with_data: s.dates_with_data,
    dates_in_window: s.dates_in_window,
    dates_matched: s.dates_matched,
    requests: s.requests,
    failed: s.failed,
    min_price_cents: s.min_price_cents,
    min_near_holiday: s.min_near_holiday,
    error: erro,
  };
  const insertCheck = (row: Record<string, unknown>) =>
    client.from("price_checks").insert(row).select("id").single();
  let { data: check, error: checkErr } = await insertCheck({
    ...base,
    near_skipped: s.near_skipped,
  });
  // Deploy antes da migração do piloto: grava sem as colunas novas em vez de perder a checagem.
  if (checkErr && /near_/.test(checkErr.message))
    ({ data: check, error: checkErr } = await insertCheck(base));
  if (checkErr || !check) {
    const msg = checkErr?.message ?? "falha ao gravar a checagem";
    await finish(msg);
    return { ok: false, error: msg };
  }
  const checkId = check.id as string;

  await gravarPrecos(client, monitor, result, checkId, now);
  await apagarRepartidas(client, repartidas, result.google);
  await finish(erro);
  const buscadas = google.datas.map((d) => d.target.date);
  const trecho = {
    userId: monitor.user_id,
    origin: monitor.origin,
    destination: monitor.destination,
    hoje: utcToLocal(now, airportTimeZone(monitor.origin) ?? "America/Sao_Paulo").slice(0, 10),
  };
  await guardarBuscasPorData(client, trecho, buscadas, !monitor.allow_connections, result);
  await repartirBusca(client, monitor, buscadas, result, { now, today, holidays });
  return { ok: true, result, checkId };
}

/** Na rotina, a busca normal não traz nada: só vale o que o Google mostrou hoje. */
const SO_GOOGLE: PriceProvider = {
  ...serpapi(),
  search: async () => ({ offers: [], requests: 0, failedDates: [], datesWithData: [] }),
};

/** Até quanto cada monitor da rotina aceita pagar. */
async function tetosDaRotina(client: SupabaseClient, m: MonitorRow, rotina: Rotina) {
  const lidos = await client
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", m.user_id)
    .in(
      "id",
      monitoresDaRotina(rotina).map((x) => x.id),
    );
  const linhas = exigir(lidos, "Falha ao ler o teto da rotina") ?? [];
  return new Map(linhas.map(toRow).map((x) => [x.id, nearThreshold(x)]));
}

/**
 * O Google nesta checagem. Na rotina, a manhã dela (rotina-no-google-motor.ts). Fora dela,
 * busca do Google de 2 a 5 meses à frente (regra de 04/12) e de uma viagem próxima por dia
 * (regra de 25/12): o calendário da rota, uma vez
 * por dia, e as datas que este monitor busca agora. Só com chave da SerpApi do próprio
 * usuário, monitor no Travelpayouts e cota grátis do mês sobrando. Na dúvida (erro ao
 * contar), não busca: nunca passa do plano grátis.
 */
async function googleDoDia(
  client: SupabaseClient,
  monitor: MonitorRow,
  now: string,
  holidays: HolidayEvent[],
  p: Pick<Contexto, "voosNoTrecho" | "semViagem" | "diasDeFeriado"> & {
    rotina?: Rotina | null;
    daRotina: boolean;
    pedidas?: string[];
  },
): Promise<{
  use: BuscasDoGoogle | null;
  skipped: string | null;
  datas: DataEscolhida[];
  precos?: Map<string, number>;
  erro?: string | null;
}> {
  const nada = { use: null, skipped: null, datas: [] };
  if (monitor.provider !== "travelpayouts") return nada;
  // As buscas do Google são todas de quem usa o app (aba Pessoas, exemplo 13).
  if (monitor.para !== null) return nada;
  const key = await getDecryptedKeyWith(client, monitor.user_id, "serpapi").catch(() => null);
  if (!key) return nada;
  const usar = (datas: DataEscolhida[]): BuscasDoGoogle => ({
    provider: getProvider("serpapi"),
    apiKey: key,
    targets: datas.map((d) => d.target),
    // Espera curta por busca: o agendador tem 60 s para tudo.
    fetchImpl: (url, init) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA_DA_BUSCA_POR_DATA_MS) }),
  });
  const { rotina, daRotina, ...resolvido } = p;
  if (rotina && daRotina) {
    const today = utcToLocal(now, airportTimeZone(monitor.origin) ?? "America/Sao_Paulo");
    const { datas, motivo, precos, erro } = await manhaDaRotina({
      ...resolvido,
      client,
      monitor,
      rotina,
      key,
      now,
      today: today.slice(0, 10),
      holidays,
    });
    return { use: usar(datas), skipped: motivo, datas, precos, erro };
  }
  // Outra busca na mesma rota aproveita o que a da rotina trouxe, sem gastar.
  const daMesmaRota = (m: { origin: string; destination: string }) =>
    m.origin === monitor.origin && m.destination === monitor.destination;
  if (monitoresDaRotina(rotina).some(daMesmaRota)) return { ...nada, use: usar([]) };
  // Buscas por data do piloto antigo (até 04/12) ficaram em price_checks e contam no teto.
  const { data, error } = await client
    .from("price_checks")
    .select("near_requests")
    .eq("user_id", monitor.user_id)
    .eq("near_provider", "serpapi")
    .gte("checked_at", monthStart(now));
  if (error) return { ...nada, skipped: "não deu para contar a cota" };
  const used = (data ?? []).reduce((n, r) => n + Number(r.near_requests ?? 0), 0);
  const { datas, motivo } = await rodarGoogleDoDia(
    client,
    monitor,
    key,
    now,
    used,
    holidays,
    undefined,
    undefined,
    monitoresDaRotina(rotina),
  );
  return { use: usar(datas), skipped: motivo, datas };
}
