import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { holidaysAround, overridesFromRows } from "@/lib/holidays";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { avisosDoGmail } from "@/lib/mail/mudancas-repo";
import { gmailExpirado } from "@/lib/mail/status";
import { retryDecision, type AttemptState } from "@/lib/notify/delivery";
import type { loadChannelConfig, Recipient } from "@/lib/notify/dispatch";
import { dueEvents, isQuietHours, prontosParaEnviar, type NotifyEvent } from "@/lib/notify/events";
import { holidayEvents, type HolidayMonitor } from "@/lib/notify/holiday-events";
import { enviarUmaVez } from "@/lib/notify/registro";
import { avisosDoGoogleParado } from "@/lib/prices/google-situacao";
import { holidayPreferences, type Profile } from "@/lib/profiles/repo";
import { avisosDoResumo } from "@/lib/semanas/repo";
import { rotinaDe } from "@/lib/semanas/semanas";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import type { DadosDoCiclo } from "./dados-do-ciclo";

/** Avisos enviados, adiados pela janela silenciosa e que falharam em todos os canais. */
export interface Contagem {
  sent: number;
  deferred: number;
  failed: number;
}

/** A pessoa está na janela em que pediu silêncio? */
export const emSilencio = (p: Profile, now: string) =>
  isQuietHours(now, p.timezone, p.quiet_hours_start, p.quiet_hours_end);

/**
 * Os avisos de todas as pessoas, menos os de preço. Cada uma é isolada: um perfil com dado
 * inválido ou um canal fora do ar não impede os avisos das outras.
 */
export async function enviarAvisosDasPessoas(
  admin: SupabaseClient,
  dados: DadosDoCiclo,
  cfg: Awaited<ReturnType<typeof loadChannelConfig>>,
  now: string,
): Promise<Contagem & { userErrors: number }> {
  const conta = { sent: 0, deferred: 0, failed: 0, userErrors: 0 };
  const extrasDe = await avisosExtras(admin, now);
  for (const p of dados.perfis) {
    try {
      const avisos = [...(await avisosDaPessoa(p, dados, now)), ...extrasDe(p.id)];
      if (!avisos.length) continue;
      const prontos = prontosParaEnviar(avisos, now, p.timezone || DEFAULT_TZ, p.quiet_hours_end);
      const destino = dados.destinoDe(p);
      const r = await deliverNew(admin, p.id, prontos, emSilencio(p, now), destino, cfg, now);
      conta.sent += r.sent;
      conta.deferred += r.deferred;
      conta.failed += r.failed;
    } catch (e) {
      conta.userErrors++;
      await registrarFalha("agendador:avisos", e);
    }
  }
  return conta;
}

/** O que há para avisar a esta pessoa agora: viagens, feriados e Gmail desconectado. */
export async function avisosDaPessoa(
  p: Profile,
  dados: Pick<
    DadosDoCiclo,
    "voosDe" | "passagensDe" | "creditosDe" | "monitoresDe" | "ajustesDe" | "gmailVencidoDe"
  >,
  now: string,
): Promise<NotifyEvent[]> {
  const bookings = dados.passagensDe(p.id);
  const flights = dados.voosDe(p.id);
  const monitors = dados.monitoresDe(p.id);
  const avisos = dueEvents({
    bookings,
    flights,
    credits: dados.creditosDe(p.id),
    now,
    ...casaERotina(p.home_city, monitors),
  });
  try {
    const today = utcToLocal(now, p.timezone || DEFAULT_TZ).slice(0, 10);
    const holidays = holidaysAround(
      today,
      holidayPreferences(p, lugaresDaRotina(monitors)),
      overridesFromRows(dados.ajustesDe(p.id)),
    );
    avisos.push(...holidayEvents({ bookings, flights, monitors, holidays, today, now }));
  } catch (e) {
    // Feriados nunca derrubam os demais avisos.
    await registrarFalha("agendador:feriados", e);
  }
  return [...avisos, ...gmailExpirado(dados.gmailVencidoDe(p.id), now)];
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
      events.flatMap((e) => [e.key, ...(e.jaDito ?? [])]),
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
    if (e.jaDito?.some((k) => prev.get(k)?.status === "sent")) continue;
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
