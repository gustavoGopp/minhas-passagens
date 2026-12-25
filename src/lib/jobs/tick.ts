import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha, limparFalhasAntigas } from "@/lib/falhas";
import { limparConsumoAntigo } from "@/lib/extract/consumo";
import { holidaysAround, overridesFromRows } from "@/lib/holidays";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { listDecryptedKeys } from "@/lib/integrations/repo";
import { gmailHealth } from "@/lib/mail/accounts";
import { advanceRunningScans, syncAccounts } from "@/lib/mail/scan";
import { avisosDoGmail } from "@/lib/mail/mudancas-repo";
import { gmailExpirado } from "@/lib/mail/status";
import { getConfig, setConfig } from "@/lib/notify/config";
import {
  alertasCobertos,
  retryDecision,
  type AttemptState,
  type Outcome,
} from "@/lib/notify/delivery";
import { loadChannelConfig, type Recipient } from "@/lib/notify/dispatch";
import { dueEvents, isQuietHours, prontosParaEnviar, type NotifyEvent } from "@/lib/notify/events";
import { holidayEvents, type HolidayMonitor } from "@/lib/notify/holiday-events";
import { enviarUmaVez } from "@/lib/notify/registro";
import {
  carimbarTentativa,
  markPriceAlertsFailed,
  markPriceAlertsSent,
  pendingPriceEvents,
  MONITORS_PER_TICK,
  runDueMonitors,
} from "@/lib/prices/jobs";
import { rodarCompraDeMentira } from "@/lib/mentira/motor";
import { avisosDoGoogleParado } from "@/lib/prices/google-situacao";
import { lerRegraGravada } from "@/lib/prices/linha";
import { guardarPrecosDoDia } from "@/lib/prices/precos-do-dia";
import { vencidos } from "@/lib/prices/vencidos";
import { holidayPreferences, type Profile } from "@/lib/profiles/repo";
import { rotinaDe } from "@/lib/semanas/semanas";
import { avisosDoResumo } from "@/lib/semanas/repo";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { exigir } from "@/lib/supabase/exigir";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import type { CreditRow } from "@/lib/trips/rules";
import { utcToLocal } from "@/lib/trips/time";
import { dailyDue, retentionCutoffs } from "./health";

export interface TickResult {
  ok: true;
  sent: number;
  deferred: number;
  /** Avisos cujos canais falharam (serão tentados de novo). */
  failed: number;
  /** Usuários pulados por erro neste tick (os demais seguem). */
  userErrors: number;
  prices:
    | { checked: number; failed: number; skipped: number; sent: number; deferred: number }
    | { error: string };
  retention: { observations: number; checks: number } | { error: string } | null;
  /** Varreduras do Gmail avançadas neste tick (com o tempo que sobrou). */
  mailScans: { advanced: number } | { error: string };
  /** Sincronização contínua do Gmail (contas lidas e e-mails novos na fila). */
  mailSync: { synced: number; found: number } | { error: string };
  /** Renovação diária do acesso ao Gmail (null se não há cliente OAuth configurado). */
  gmail: { checked: number; expired: number; failed: number } | { error: string } | null;
  at: string;
}

/**
 * Um ciclo do agendador: avisos de passagens e feriados, checagens de preço
 * vencidas, avisos de preço e a limpeza diária. `recordTick` grava o horário em
 * app_config (o vigia diário roda sem gravar, para não esconder o pg_cron parado).
 */
/** Tempo do tick para começar checagens de preço (a função da Vercel tem 60 s). */
export const TICK_BUDGET_MS = 35_000;
/** Até quando o tick avança varreduras do Gmail (sobra folga para responder). */
export const MAIL_BUDGET_MS = 48_000;

export async function runTick(
  opts: { now?: string; recordTick?: boolean } = {},
): Promise<TickResult> {
  const startedAt = Date.now();
  const admin = createSupabaseAdminClient();
  const now = opts.now ?? new Date().toISOString();
  if (opts.recordTick !== false) await setConfig({ last_tick_at: now });

  // Antes de ler os perfis: assim um acesso que acabou de expirar já gera o aviso neste tick.
  const gmail: TickResult["gmail"] = await gmailHealth(admin, now).catch(
    falhou("agendador:gmail-acesso"),
  );

  const today = now.slice(0, 10);
  const since = new Date(Date.parse(now) - 2 * 86_400_000).toISOString();

  const [profiles, links, subs, flights, credits, monitors, overrides, mail] = await Promise.all([
    admin.from("profiles").select("*"),
    admin.from("telegram_links").select("user_id, chat_id").not("chat_id", "is", null),
    admin.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth"),
    admin
      .from("flights")
      .select(
        "id, user_id, booking_id, airline, flight_number, origin, destination, departs_at, arrives_at, passenger, checkin_done, ignore_missing_leg, ignore_missing_return, sem_uso",
      )
      .gte("departs_at", since),
    admin
      .from("refunds_credits")
      .select(
        "id, user_id, booking_id, kind, provider, amount_cents, remaining_cents, currency, issued_on, expires_on, notes",
      )
      .eq("kind", "credit")
      .gte("expires_on", today),
    admin
      .from("price_monitors")
      .select(
        "id, user_id, name, kind, origin, destination, rule, horizon_weeks, active, long_weekend, created_at",
      )
      .eq("active", true),
    admin.from("holiday_overrides").select("user_id, action, date, event_key, name, kind"),
    admin.from("mail_accounts").select("user_id, status, connected_at").eq("status", "expired"),
  ]);
  for (const r of [profiles, links, subs, flights, credits, monitors, overrides, mail]) {
    if (r.error) throw new Error(r.error.message);
  }

  const bookingIds = [...new Set((flights.data ?? []).map((f) => f.booking_id as string))];
  const bookingsRes = bookingIds.length
    ? await admin
        .from("bookings")
        .select(
          "id, user_id, locator, airline, seller, channel, amount_cents, currency, miles, taxes_cents, purchased_on, tag, status, source, notes",
        )
        .in("id", bookingIds)
    : { data: [], error: null };
  if (bookingsRes.error) throw new Error(bookingsRes.error.message);

  const group = <T extends { user_id: string }>(rows: T[] | null) => {
    const m = new Map<string, T[]>();
    for (const r of rows ?? []) m.set(r.user_id, [...(m.get(r.user_id) ?? []), r]);
    return m;
  };
  const flightsBy = group(flights.data as (FlightRow & { user_id: string })[]);
  const bookingsBy = group(bookingsRes.data as (BookingRow & { user_id: string })[]);
  const creditsBy = group(credits.data as (CreditRow & { user_id: string })[]);
  const monitorsBy = group(await monitoresDosAvisos(monitors.data ?? []));
  const overridesBy = group(
    overrides.data as {
      user_id: string;
      action: string;
      date: string;
      event_key: string | null;
      name: string | null;
      kind: string | null;
    }[],
  );
  const subsBy = group(
    subs.data as { id: string; user_id: string; endpoint: string; p256dh: string; auth: string }[],
  );
  const extrasDe = await avisosExtras(admin, now);
  const expiredMailBy = new Map(
    (mail.data ?? []).map((m) => [m.user_id as string, { connected_at: m.connected_at as string }]),
  );
  const chatBy = new Map((links.data ?? []).map((l) => [l.user_id as string, Number(l.chat_id)]));

  const cfg = await loadChannelConfig();
  const resendKeys = await listDecryptedKeys(admin, "resend").catch(
    () => new Map<string, string>(),
  );
  let sent = 0;
  let deferred = 0;

  const profileRows = (profiles.data ?? []) as Profile[];
  const profileBy = new Map(profileRows.map((p) => [p.id, p]));
  const quietFor = (p: Profile) =>
    isQuietHours(now, p.timezone, p.quiet_hours_start, p.quiet_hours_end);
  const recipientFor = (p: Profile): Recipient => {
    const raw = p as Profile & {
      notify_telegram?: boolean;
      notify_push?: boolean;
      notify_email?: boolean;
    };
    return {
      userId: p.id,
      email: p.email ?? null,
      notifyTelegram: Boolean(raw.notify_telegram),
      notifyPush: Boolean(raw.notify_push),
      notifyEmail: Boolean(raw.notify_email),
      telegramChatId: chatBy.get(p.id) ?? null,
      pushSubs: subsBy.get(p.id) ?? [],
      resendKey: resendKeys.get(p.id) ?? null,
    };
  };

  let failed = 0;
  let userErrors = 0;
  for (const p of profileRows) {
    // Cada usuário é isolado: um perfil com dado inválido ou um canal fora do ar
    // não impede os avisos dos demais.
    try {
      const userId = p.id;
      const tz = p.timezone || "America/Sao_Paulo";
      const userFlights = flightsBy.get(userId) ?? [];
      const userBookings = bookingsBy.get(userId) ?? [];
      const events: NotifyEvent[] = dueEvents({
        bookings: userBookings,
        flights: userFlights,
        credits: creditsBy.get(userId) ?? [],
        now,
        ...casaERotina(p.home_city, monitorsBy.get(userId)),
      });
      try {
        const localToday = utcToLocal(now, tz).slice(0, 10);
        events.push(
          ...holidayEvents({
            bookings: userBookings,
            flights: userFlights,
            monitors: monitorsBy.get(userId) ?? [],
            holidays: holidaysAround(
              localToday,
              holidayPreferences(p, lugaresDaRotina(monitorsBy.get(userId) ?? [])),
              overridesFromRows(overridesBy.get(userId) ?? []),
            ),
            today: localToday,
            now,
          }),
        );
      } catch (e) {
        // Feriados nunca derrubam os demais avisos.
        await registrarFalha("agendador:feriados", e);
      }
      events.push(...gmailExpirado(expiredMailBy.get(userId), now));
      events.push(...extrasDe(userId));
      if (!events.length) continue;
      const prontos = prontosParaEnviar(events, now, tz, p.quiet_hours_end);
      const r = await deliverNew(admin, userId, prontos, quietFor(p), recipientFor(p), cfg, now);
      sent += r.sent;
      deferred += r.deferred;
      failed += r.failed;
    } catch (e) {
      userErrors++;
      await registrarFalha("agendador:avisos", e);
    }
  }

  // Monitor de preços: primeiro os avisos pendentes e a limpeza diária (rápidos),
  // depois as checagens vencidas, dentro do orçamento de tempo. Falhas aqui não
  // derrubam os avisos acima.
  let prices: TickResult["prices"];
  const retention: TickResult["retention"] = await dailyRetention(admin, now);
  try {
    let priceSent = 0;
    let priceDeferred = 0;
    const pending = await pendingPriceEvents(
      admin,
      now,
      (id) => profileBy.get(id)?.timezone ?? "America/Sao_Paulo",
      (id) => {
        const status = new Map((bookingsBy.get(id) ?? []).map((b) => [b.id, b.status]));
        return (flightsBy.get(id) ?? []).map((f) => ({
          airline: f.airline,
          origin: f.origin,
          destination: f.destination,
          departs_at: f.departs_at,
          status: status.get(f.booking_id) ?? "",
        }));
      },
    );
    for (const pe of pending) {
      try {
        const p = profileBy.get(pe.userId);
        if (pe.expired || !p) {
          await markPriceAlertsSent(admin, pe.alertIds, [], now);
          continue;
        }
        if (retryDecision(pe.attempt, now) !== "attempt") continue;
        if (quietFor(p)) {
          priceDeferred++;
          continue;
        }
        const outcome = await avisarPreco(admin, recipientFor(p), pe, cfg, now);
        if (outcome.kind === "wait") continue;
        if (outcome.kind === "sent") {
          await markPriceAlertsSent(admin, pe.alertIds, outcome.channels, now);
          priceSent++;
        } else if (outcome.kind === "no_channel") {
          // Preço é perecível: sem canal, o aviso é resolvido (fica a marca "sem canal").
          await markPriceAlertsFailed(admin, pe.alertIds, pe.attempt, "sem canal", now, true);
        } else {
          await markPriceAlertsFailed(admin, pe.alertIds, pe.attempt, outcome.error, now, false);
          failed++;
        }
      } catch (e) {
        userErrors++;
        await registrarFalha("agendador:avisos-de-preco", e);
      }
    }
    const run = await checarPrecos(admin, now, startedAt + TICK_BUDGET_MS);
    prices = { ...run, sent: priceSent, deferred: priceDeferred };
  } catch (e) {
    prices = { error: (e as Error).message };
    await registrarFalha("agendador:precos", e);
  }

  const mailSync: TickResult["mailSync"] = await syncAccounts(
    admin,
    now,
    startedAt + MAIL_BUDGET_MS,
  ).catch(falhou("agendador:gmail-sincronizacao"));
  const mailScans: TickResult["mailScans"] = await advanceRunningScans(
    admin,
    startedAt + MAIL_BUDGET_MS,
  ).catch(falhou("agendador:gmail-busca"));

  return {
    ok: true,
    sent,
    deferred,
    failed,
    userErrors,
    prices,
    retention,
    mailScans,
    mailSync,
    gmail,
    at: now,
  };
}

/**
 * Aviso de preço: confere o registro antes (o estado principal fica em price_alerts).
 * - Já anotado como enviado: não sai de novo; só os alertas que existiam naquele envio
 *   são marcados. Alerta que chegou depois continua pendente e sai no ciclo seguinte.
 * - "Enviando" recente: espera, porque não dá para saber se saiu.
 * - "Enviando" que esgotou as tentativas: o aviso é encerrado com o motivo.
 * Nesses três casos volta "wait": não há mais nada a marcar neste ciclo.
 */
async function avisarPreco(
  admin: SupabaseClient,
  r: Recipient,
  pe: Awaited<ReturnType<typeof pendingPriceEvents>>[number],
  cfg: Awaited<ReturnType<typeof loadChannelConfig>>,
  now: string,
): Promise<Outcome | { kind: "wait" }> {
  const envio = await enviarUmaVez(admin, r, pe.event, cfg, now, pe.attempt, {
    conferirRegistro: true,
    antesDeSair: () => carimbarTentativa(admin, pe.alertIds, now),
  });
  // O registro vale só para os alertas que foram naquela tentativa. Os outros seguem
  // pendentes e saem no próximo aviso.
  const cobertos = (em: string | null) => alertasCobertos(pe.alertas, pe.alertaDaChave, em);
  if (envio.kind === "already_sent") {
    await markPriceAlertsSent(admin, cobertos(envio.em), envio.channels, now);
    return { kind: "wait" };
  }
  if (envio.kind === "gave_up") {
    await markPriceAlertsFailed(admin, cobertos(envio.em), pe.attempt, envio.error, now, true);
    return { kind: "wait" };
  }
  return envio;
}

/**
 * Envia os avisos ainda não entregues (um por evento). Cada um é anotado como
 * "enviando" antes de sair (M5) e só conta como enviado se algum canal funcionou; sem
 * canal configurado não registra nada (o aviso sai quando houver canal, se ainda
 * valer); com falha, tenta de novo com espera crescente.
 */
async function deliverNew(
  admin: SupabaseClient,
  userId: string,
  events: NotifyEvent[],
  quiet: boolean,
  recipient: Recipient,
  cfg: Awaited<ReturnType<typeof loadChannelConfig>>,
  now: string,
) {
  const { data: logged, error } = await admin
    .from("notification_log")
    .select("event_key, status, attempts, last_attempt_at")
    .eq("user_id", userId)
    .in(
      "event_key",
      events.map((e) => e.key),
    );
  // Sem saber o que já foi enviado, não envia nada (evita repetir tudo).
  if (error) throw new Error(`notification_log: ${error.message}`);
  const prev = new Map(
    (logged ?? []).map((l) => [
      l.event_key as string,
      {
        status: l.status as AttemptState["status"],
        attempts: Number(l.attempts),
        last_attempt_at: (l.last_attempt_at as string | null) ?? null,
      },
    ]),
  );
  let sent = 0;
  let deferred = 0;
  let failed = 0;
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.key)) continue;
    seen.add(e.key);
    const before = prev.get(e.key);
    if (retryDecision(before, now) !== "attempt") continue;
    if (quiet && !e.urgent) {
      deferred++;
      continue; // tenta de novo depois da janela silenciosa
    }
    const outcome = await enviarUmaVez(admin, recipient, e, cfg, now, before);
    if (outcome.kind === "sent") sent++;
    else if (outcome.kind === "failed") failed++;
  }
  return { sent, deferred, failed };
}

/** As checagens vencidas; num ciclo sem nenhuma, a rodada diária da compra de mentira. */
async function checarPrecos(admin: SupabaseClient, now: string, deadline: number) {
  const run = await runDueMonitors(admin, now, MONITORS_PER_TICK, deadline);
  const ocupado = run.checked + run.failed + run.skipped > 0;
  await rodarCompraDeMentira(admin, now, { ocupado, prazo: deadline }).catch(
    falhou("agendador:compra-de-mentira"),
  );
  return run;
}

/**
 * Uma vez por dia (UTC): apaga observações > 180 dias e checagens > 365 dias,
 * e pausa monitores cujas datas já passaram.
 */
async function dailyRetention(
  admin: SupabaseClient,
  now: string,
): Promise<TickResult["retention"]> {
  try {
    const { retention_last_run } = await getConfig(["retention_last_run"]);
    if (!dailyDue(retention_last_run, now)) return null;
    await setConfig({ retention_last_run: now.slice(0, 10) });
    const cut = retentionCutoffs(now);
    // Antes de apagar as observações velhas. Falha aqui não segura a limpeza: o resumo do
    // que tem 180 dias já foi feito há muito tempo.
    await guardarPrecosDoDia(admin, now).catch(falhou("agendador:precos-do-dia"));
    const obs = await admin
      .from("price_observations")
      .delete({ count: "exact" })
      .lt("observed_at", cut.price_observations);
    if (obs.error) throw new Error(obs.error.message);
    const checks = await admin
      .from("price_checks")
      .delete({ count: "exact" })
      .lt("checked_at", cut.price_checks);
    if (checks.error) throw new Error(checks.error.message);
    // Uma falha aqui não segura o apagamento do que vem abaixo.
    await pausarVencidos(admin, now).catch(falhou("agendador:monitores-vencidos"));
    // Candidatos da importação do Gmail: apagados 30 dias depois da decisão.
    exigir(
      await admin
        .from("import_candidates")
        .delete()
        .neq("status", "pending")
        .lt("decided_at", new Date(Date.parse(now) - 30 * 86_400_000).toISOString()),
      "Falha ao apagar passagens encontradas antigas",
    );
    // Registro de falhas: 30 dias.
    await limparFalhasAntigas(now);
    // Consumo da leitura com IA: 400 dias.
    await limparConsumoAntigo(now, admin);
    return { observations: obs.count ?? 0, checks: checks.count ?? 0 };
  } catch (e) {
    await registrarFalha("agendador:limpeza-diaria", e);
    return { error: (e as Error).message };
  }
}

/**
 * Monitores de datas que já passaram ficam pausados, os de um feriadão inclusive (issue 133).
 * Vale a regra gravada, não o feriadão de origem: a pessoa pode ter trocado as datas.
 */
async function pausarVencidos(admin: SupabaseClient, now: string) {
  const { data, error } = await admin
    .from("price_monitors")
    .select("id, rule")
    .eq("active", true)
    .eq("kind", "dates");
  if (error) throw new Error(`Falha ao ler os monitores de datas: ${error.message}`);
  const lidos: { id: string; rule: ReturnType<typeof lerRegraGravada> }[] = [];
  for (const m of data ?? []) {
    try {
      lidos.push({ id: String(m.id), rule: lerRegraGravada(m.rule, String(m.id)) });
    } catch (e) {
      await registrarFalha("agendador:regra-do-monitor", e);
    }
  }
  const ids = vencidos(lidos, now);
  if (!ids.length) return;
  exigir(
    await admin
      .from("price_monitors")
      .update({ active: false, next_check_at: null })
      .in("id", ids)
      .eq("active", true),
    "Falha ao pausar monitores de datas passadas",
  );
}

/** Avisos com leitura própria: achados do Gmail, Google Flights parado e resumo de domingo. */
async function avisosExtras(admin: SupabaseClient, now: string) {
  const nenhum = () => new Map<string, NotifyEvent[]>();
  const [gmail, google, resumo] = await Promise.all([
    avisosDoGmail(admin, now).catch(async (e) => {
      await registrarFalha("agendador:gmail-avisos", e);
      return nenhum();
    }),
    avisosDoGoogleParado(admin, now).catch(async (e) => {
      await registrarFalha("agendador:google-parado", e);
      return nenhum();
    }),
    avisosDoResumo(admin, now).catch(async (e) => {
      await registrarFalha("agendador:resumo-de-domingo", e);
      return nenhum();
    }),
  ]);
  return (userId: string) => [gmail, google, resumo].flatMap((a) => a.get(userId) ?? []);
}

/** A cidade de casa e a rotina (monitores semanais) da pessoa, para os avisos de viagem. */
function casaERotina(homeCity: string | null | undefined, monitores: HolidayMonitor[] = []) {
  const casa = homeCity ?? null;
  return { homeCity: casa, rotina: rotinaDe(monitores, casa) };
}

/** Para `.catch(...)`: grava a falha no registro e devolve o `{ error }` do resultado do ciclo. */
/**
 * Monitores para os avisos de feriado, com a regra conferida (P27). Regra fora do
 * formato: o monitor fica de fora dos avisos e a falha vai para o registro.
 */
async function monitoresDosAvisos(
  linhas: (Omit<HolidayMonitor, "rule"> & {
    rule: unknown;
    user_id: string;
    created_at: string;
  })[],
): Promise<(HolidayMonitor & { user_id: string })[]> {
  const lidos: (HolidayMonitor & { user_id: string })[] = [];
  // Do mais antigo ao mais novo, como nas telas: o primeiro diz qual é a rotina.
  for (const m of [...linhas].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    try {
      const rule = lerRegraGravada(m.rule, m.id);
      lidos.push({ ...m, origin: m.origin.trim(), destination: m.destination.trim(), rule });
    } catch (e) {
      await registrarFalha("agendador:regra-do-monitor", e);
    }
  }
  return lidos;
}

function falhou(origem: string) {
  return async (e: unknown): Promise<{ error: string }> => {
    await registrarFalha(origem, e);
    return { error: e instanceof Error ? e.message : String(e) };
  };
}
