import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { avisosDoGmail, novasPorConferir } from "@/lib/mail/mudancas-repo";
import { gmailExpirado } from "@/lib/mail/status";
import { retryDecision, type AttemptState } from "@/lib/notify/delivery";
import type { loadChannelConfig, Recipient } from "@/lib/notify/dispatch";
import {
  dueEvents,
  isQuietHours,
  paraODomingo,
  prontosParaEnviar,
  type NotifyEvent,
} from "@/lib/notify/events";
import { enviarUmaVez } from "@/lib/notify/registro";
import type { Profile } from "@/lib/profiles/repo";
import { avisosDaFalta } from "@/lib/semanas/falta-perto-repo";
import { avisosDoResumo } from "@/lib/semanas/repo";
import { rotinaDe } from "@/lib/semanas/semanas";
import { DEFAULT_TZ } from "@/lib/trips/draft";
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
  const extrasDe = await avisosExtras(admin, dados, now);
  for (const p of dados.perfis) {
    try {
      const avisos = [...avisosDaPessoa(p, dados, now), ...extrasDe(p.id)];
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

type DadosDasViagens = Pick<
  DadosDoCiclo,
  "voosDe" | "passagensDe" | "creditosDe" | "monitoresDe" | "gmailVencidoDe"
>;

const viagensDe = (p: Pick<Profile, "id" | "home_city">, dados: DadosDasViagens, now: string) => {
  const casa = p.home_city ?? null;
  return {
    bookings: dados.passagensDe(p.id),
    flights: dados.voosDe(p.id),
    credits: dados.creditosDe(p.id),
    now,
    homeCity: casa,
    rotina: rotinaDe(dados.monitoresDe(p.id), casa),
  };
};

/**
 * O que há para avisar a esta pessoa na hora: viagens, crédito e Gmail desconectado. Feriado não
 * vira aviso, só aparece no app (exemplo 14 de 26/12/2026).
 */
export const avisosDaPessoa = (p: Profile, dados: DadosDasViagens, now: string): NotifyEvent[] => [
  ...dueEvents(viagensDe(p, dados, now)),
  ...gmailExpirado(dados.gmailVencidoDe(p.id), now),
];

/** O que esperou para entrar no resumo de domingo desta pessoa, uma linha cada. */
async function pendenciasDoDomingo(
  admin: SupabaseClient,
  p: Profile,
  dados: DadosDasViagens,
  now: string,
): Promise<string[]> {
  // Falha no Gmail não esconde o crédito que vence nem os voos que se chocam.
  const novas = await novasPorConferir(admin, p.id, now).catch(async (e) => {
    await registrarFalha("agendador:pendencias-do-gmail", e);
    return 0;
  });
  return [
    ...(novas
      ? [
          novas === 1
            ? "1 passagem nova do Gmail espera você conferir."
            : `${novas} passagens novas do Gmail esperam você conferir.`,
        ]
      : []),
    ...paraODomingo(viagensDe(p, dados, now)),
  ];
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

/** Avisos com leitura própria: achados do Gmail, trecho perto sem passagem e resumo de domingo. */
async function avisosExtras(admin: SupabaseClient, dados: DadosDoCiclo, now: string) {
  const semCair = (origem: string) => async (e: unknown) => {
    await registrarFalha(origem, e);
    return new Map<string, NotifyEvent[]>();
  };
  const perfis = new Map(dados.perfis.map((p) => [p.id, p]));
  const pendencias = async (userId: string) => {
    const p = perfis.get(userId);
    return p ? pendenciasDoDomingo(admin, p, dados, now) : [];
  };
  const extras = await Promise.all([
    avisosDoGmail(admin, now).catch(semCair("agendador:gmail-avisos")),
    avisosDaFalta(admin, now).catch(semCair("agendador:falta-perto")),
    avisosDoResumo(admin, now, pendencias).catch(semCair("agendador:resumo-de-domingo")),
  ]);
  return (userId: string) => extras.flatMap((a) => a.get(userId) ?? []);
}
