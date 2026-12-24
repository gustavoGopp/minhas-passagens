import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { todayInBrazil } from "@/lib/trips/draft";
import type { CreditRow } from "@/lib/trips/rules";
import { COLUNAS_DO_CANDIDATO, vouchersDe } from "./candidatos";
import { paraConfirmar, type VoucherAchado } from "./voucher";

/** Vouchers lidos do Gmail que a pessoa ainda não guardou em Créditos nem descartou. */
export async function vouchersPendentes(
  userId: string,
  credits: CreditRow[],
  now?: string,
): Promise<VoucherAchado[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("import_candidates")
    .select(COLUNAS_DO_CANDIDATO)
    .eq("user_id", userId)
    .eq("status", "pending")
    .not("draft->voucher", "is", null)
    .order("received_at");
  if (error) throw new Error(`Falha ao ler os vouchers: ${error.message}`);
  return paraConfirmar(vouchersDe(data ?? []), credits, todayInBrazil(now));
}
