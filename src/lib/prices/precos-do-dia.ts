import type { SupabaseClient } from "@supabase/supabase-js";

/** Folga para a limpeza diária que falhou uns dias não deixar buraco. */
const DIAS_RELIDOS = 7;

/**
 * Guarda o menor preço de cada voo em cada dia (tabela `precos_do_dia`), antes de as
 * observações serem apagadas. Na primeira vez, resume tudo o que ainda existe.
 */
export async function guardarPrecosDoDia(admin: SupabaseClient, now: string): Promise<number> {
  const ja = await admin.from("precos_do_dia").select("visto_em").limit(1);
  if (ja.error) throw new Error(`precos_do_dia: ${ja.error.message}`);
  const p_desde = ja.data?.length
    ? new Date(Date.parse(now) - DIAS_RELIDOS * 86_400_000).toISOString()
    : null;
  const { data, error } = await admin.rpc("guardar_precos_do_dia", { p_desde });
  if (error) throw new Error(`guardar_precos_do_dia: ${error.message}`);
  return Number(data ?? 0);
}
