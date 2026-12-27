import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limparConsumoAntigo } from "@/lib/extract/consumo";
import { limparFalhasAntigas, registrarFalha } from "@/lib/falhas";
import { addDays } from "@/lib/holidays/dates";
import { getConfig, setConfig } from "@/lib/notify/config";
import { lerRegraGravada } from "@/lib/prices/linha";
import { guardarPrecosDoDia } from "@/lib/prices/precos-do-dia";
import { vencidos } from "@/lib/prices/vencidos";
import { exigir } from "@/lib/supabase/exigir";
import { falhou } from "./falhou";
import { dailyDue, retentionCutoffs } from "./health";

/** Quantas linhas saíram; null se a limpeza de hoje já rodou. */
export type Limpeza = { observations: number; checks: number } | { error: string } | null;

/**
 * Uma vez por dia (UTC): apaga observações > 180 dias e checagens > 365 dias,
 * e pausa monitores cujas datas já passaram.
 */
export async function limpezaDiaria(admin: SupabaseClient, now: string): Promise<Limpeza> {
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
    // Telas abertas: 90 dias (exemplo 12 aprovado em 26/12/2026).
    exigir(
      await admin
        .from("telas_abertas")
        .delete()
        .lt("dia", addDays(now.slice(0, 10), -90)),
      "Falha ao apagar a contagem de telas antiga",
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
