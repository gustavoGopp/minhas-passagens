import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { listDecryptedKeys } from "@/lib/integrations/repo";
import type { overridesFromRows } from "@/lib/holidays";
import type { Recipient } from "@/lib/notify/dispatch";
import type { HolidayMonitor } from "@/lib/notify/holiday-events";
import { lerRegraGravada } from "@/lib/prices/linha";
import type { Profile } from "@/lib/profiles/repo";
import { todayInBrazil, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import type { CreditRow } from "@/lib/trips/rules";

/** O que o ciclo lê do banco de uma vez, separado por pessoa. */
export interface DadosDoCiclo {
  perfis: Profile[];
  voosDe: PorPessoa<FlightRow>;
  passagensDe: PorPessoa<BookingRow>;
  creditosDe: PorPessoa<CreditRow>;
  monitoresDe: PorPessoa<HolidayMonitor>;
  ajustesDe: PorPessoa<AjusteDeFeriado>;
  /** Gmail com o acesso vencido. */
  gmailVencidoDe: (userId: string) => { connected_at: string } | undefined;
  /** Para onde os avisos da pessoa vão. */
  destinoDe: (p: Profile) => Recipient;
}
/** As linhas de uma pessoa; vazio se ela não tem nenhuma. */
type PorPessoa<T> = (userId: string) => T[];
type AjusteDeFeriado = Parameters<typeof overridesFromRows>[0][number];

/** Separa as linhas por dono, na ordem em que vieram. */
export function porPessoa<T extends { user_id: string }>(linhas: T[] | null): PorPessoa<T> {
  const m = new Map<string, T[]>();
  for (const l of linhas ?? []) {
    const dela = m.get(l.user_id);
    if (dela) dela.push(l);
    else m.set(l.user_id, [l]);
  }
  return (userId) => m.get(userId) ?? [];
}

/** Lança se alguma leitura falhar: com dado pela metade, o ciclo avisaria errado. */
export async function lerDadosDoCiclo(admin: SupabaseClient, now: string): Promise<DadosDoCiclo> {
  const today = todayInBrazil(now);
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

  const inscricoesDe = porPessoa(subs.data as (Recipient["pushSubs"][number] & DonoDaLinha)[]);
  const chats = new Map((links.data ?? []).map((l) => [l.user_id as string, Number(l.chat_id)]));
  const vencidos = new Map(
    (mail.data ?? []).map((m) => [m.user_id as string, { connected_at: m.connected_at as string }]),
  );
  const monitoresDe = porPessoa(await monitoresDosAvisos(monitors.data ?? []));
  const resendKeys = await listDecryptedKeys(admin, "resend").catch(
    () => new Map<string, string>(),
  );
  return {
    perfis: (profiles.data ?? []) as Profile[],
    voosDe: porPessoa(flights.data as (FlightRow & DonoDaLinha)[]),
    passagensDe: porPessoa(bookingsRes.data as (BookingRow & DonoDaLinha)[]),
    creditosDe: porPessoa(credits.data as (CreditRow & DonoDaLinha)[]),
    monitoresDe,
    ajustesDe: porPessoa(overrides.data as (AjusteDeFeriado & DonoDaLinha)[]),
    gmailVencidoDe: (userId) => vencidos.get(userId),
    destinoDe: (p) => {
      const canais = p as Profile & {
        notify_telegram?: boolean;
        notify_push?: boolean;
        notify_email?: boolean;
      };
      return {
        userId: p.id,
        email: p.email ?? null,
        notifyTelegram: Boolean(canais.notify_telegram),
        notifyPush: Boolean(canais.notify_push),
        notifyEmail: Boolean(canais.notify_email),
        telegramChatId: chats.get(p.id) ?? null,
        pushSubs: inscricoesDe(p.id),
        resendKey: resendKeys.get(p.id) ?? null,
      };
    },
  };
}
type DonoDaLinha = { user_id: string };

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
