import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { alertasCobertos, retryDecision, type Outcome } from "@/lib/notify/delivery";
import type { loadChannelConfig, Recipient } from "@/lib/notify/dispatch";
import { enviarUmaVez } from "@/lib/notify/registro";
import {
  carimbarTentativa,
  markPriceAlertsFailed,
  markPriceAlertsSent,
  pendingPriceEvents,
} from "@/lib/prices/jobs";
import { rotinaDe } from "@/lib/semanas/semanas";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { emSilencio, type Contagem } from "./avisos-da-pessoa";
import type { DadosDoCiclo } from "./dados-do-ciclo";

/** Os avisos de preço que esperam na fila, um por pessoa. Falha num não segura os outros. */
export async function enviarAvisosDePreco(
  admin: SupabaseClient,
  dados: DadosDoCiclo,
  cfg: Awaited<ReturnType<typeof loadChannelConfig>>,
  now: string,
): Promise<Contagem & { userErrors: number }> {
  const conta = { sent: 0, deferred: 0, failed: 0, userErrors: 0 };
  const perfis = new Map(dados.perfis.map((p) => [p.id, p]));
  const pendentes = await pendingPriceEvents(
    admin,
    now,
    (id) => perfis.get(id)?.timezone ?? DEFAULT_TZ,
    (id) => trechosComSituacao(dados, id),
    (id) => {
      const r = rotinaDe(dados.monitoresDe(id), perfis.get(id)?.home_city ?? null);
      return new Set([r?.ida, r?.volta].flatMap((s) => s?.monitores.map((m) => m.id) ?? []));
    },
  );
  for (const pe of pendentes) {
    try {
      const p = perfis.get(pe.userId);
      if (pe.expired || !p) {
        await markPriceAlertsSent(admin, pe.alertIds, [], now);
        continue;
      }
      if (retryDecision(pe.attempt, now) !== "attempt") continue;
      if (pe.espera || emSilencio(p, now)) {
        conta.deferred++;
        continue;
      }
      const envio = await avisarPreco(admin, dados.destinoDe(p), pe, cfg, now);
      if (envio.kind === "wait") continue;
      if (envio.kind === "sent") {
        await markPriceAlertsSent(admin, pe.alertIds, envio.channels, now);
        conta.sent++;
      } else if (envio.kind === "no_channel") {
        // Preço é perecível: sem canal, o aviso é resolvido (fica a marca "sem canal").
        await markPriceAlertsFailed(admin, pe.alertIds, pe.attempt, "sem canal", now, true);
      } else {
        await markPriceAlertsFailed(admin, pe.alertIds, pe.attempt, envio.error, now, false);
        conta.failed++;
      }
    } catch (e) {
      conta.userErrors++;
      await registrarFalha("agendador:avisos-de-preco", e);
    }
  }
  return conta;
}

/** Os trechos da pessoa com a situação da passagem, para o destaque "você tem ônibus nesse dia". */
function trechosComSituacao(dados: DadosDoCiclo, userId: string) {
  const situacao = new Map(dados.passagensDe(userId).map((b) => [b.id, b.status]));
  return dados.voosDe(userId).map((f) => ({
    airline: f.airline,
    origin: f.origin,
    destination: f.destination,
    departs_at: f.departs_at,
    status: situacao.get(f.booking_id) ?? "",
    sem_uso: f.sem_uso,
  }));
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
