import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { gmailHealth } from "@/lib/mail/accounts";
import { advanceRunningScans } from "@/lib/mail/scan";
import { syncAccounts } from "@/lib/mail/sincronizacao";
import { rodarCompraDeMentira } from "@/lib/mentira/motor";
import { compararVendasDoDia } from "@/lib/vendas/motor";
import { setConfig } from "@/lib/notify/config";
import { loadChannelConfig } from "@/lib/notify/dispatch";
import { MONITORS_PER_TICK, runDueMonitors } from "@/lib/prices/jobs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enviarAvisosDasPessoas } from "./avisos-da-pessoa";
import { enviarAvisosDePreco } from "./avisos-de-preco";
import { lerDadosDoCiclo } from "./dados-do-ciclo";
import { falhou } from "./falhou";
import { limpezaDiaria, type Limpeza } from "./limpeza";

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
  retention: Limpeza;
  /** Varreduras do Gmail avançadas neste tick (com o tempo que sobrou). */
  mailScans: { advanced: number } | { error: string };
  /** Sincronização contínua do Gmail (contas lidas e e-mails novos na fila). */
  mailSync: { synced: number; found: number } | { error: string };
  /** Renovação diária do acesso ao Gmail (null se não há cliente OAuth configurado). */
  gmail: { checked: number; expired: number; failed: number } | { error: string } | null;
  at: string;
}

/** Tempo do tick para começar checagens de preço (a função da Vercel tem 60 s). */
export const TICK_BUDGET_MS = 35_000;
/** Até quando o tick avança varreduras do Gmail (sobra folga para responder). */
export const MAIL_BUDGET_MS = 48_000;

/**
 * Um ciclo do agendador, em ordem de pressa: os avisos (viagens, feriados, Gmail, resumo de
 * domingo), a limpeza diária, os avisos de preço, as checagens vencidas e, no tempo que
 * sobrar, a leitura do Gmail. Cada parte mora no seu arquivo nesta pasta. `recordTick` grava
 * o horário em app_config (o vigia diário roda sem gravar, para não esconder o pg_cron parado).
 */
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
  const dados = await lerDadosDoCiclo(admin, now);
  const cfg = await loadChannelConfig();
  const avisos = await enviarAvisosDasPessoas(admin, dados, cfg, now);

  // Primeiro a limpeza e os avisos de preço pendentes (rápidos), depois as checagens
  // vencidas, dentro do orçamento de tempo. Falhas aqui não derrubam os avisos acima.
  const retention = await limpezaDiaria(admin, now);
  let { failed, userErrors } = avisos;
  let prices: TickResult["prices"];
  try {
    const dePreco = await enviarAvisosDePreco(admin, dados, cfg, now);
    failed += dePreco.failed;
    userErrors += dePreco.userErrors;
    const run = await checarPrecos(admin, now, startedAt + TICK_BUDGET_MS);
    prices = { ...run, sent: dePreco.sent, deferred: dePreco.deferred };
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
    sent: avisos.sent,
    deferred: avisos.deferred,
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

/** As checagens vencidas; num ciclo sem nenhuma, as rodadas diárias que também usam o Google. */
async function checarPrecos(admin: SupabaseClient, now: string, deadline: number) {
  const run = await runDueMonitors(admin, now, MONITORS_PER_TICK, deadline);
  const ocupado = run.checked + run.failed + run.skipped > 0;
  await rodarCompraDeMentira(admin, now, { ocupado, prazo: deadline }).catch(
    falhou("agendador:compra-de-mentira"),
  );
  await compararVendasDoDia(admin, now, { ocupado, prazo: deadline }).catch(
    falhou("agendador:vendas"),
  );
  return run;
}
