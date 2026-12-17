import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { CreditRow, CreditUseRow } from "./rules";

const COLS =
  "id, booking_id, kind, provider, amount_cents, remaining_cents, currency, issued_on, expires_on, notes";

export async function listCredits(userId: string): Promise<CreditRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("refunds_credits")
    .select(COLS)
    .eq("user_id", userId)
    .order("issued_on", { ascending: false });
  if (error) throw new Error(`Falha ao ler créditos: ${error.message}`);
  return (data ?? []) as CreditRow[];
}

export async function addCredit(userId: string, c: Omit<CreditRow, "id">): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("refunds_credits").insert({ ...c, user_id: userId });
  if (error) throw new Error(`Falha ao salvar: ${error.message}`);
}

export async function setCreditRemaining(
  userId: string,
  id: string,
  remainingCents: number,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("refunds_credits")
    .update({ remaining_cents: remainingCents })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao atualizar o saldo: ${error.message}`);
}

export async function deleteCredit(userId: string, id: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("refunds_credits")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao apagar: ${error.message}`);
}

/** Usos de crédito para pagar passagens (issue 124). */
export async function listCreditUses(userId: string): Promise<CreditUseRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("credit_uses")
    .select("id, credit_id, booking_id, amount_cents")
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao ler créditos usados: ${error.message}`);
  return (data ?? []) as CreditUseRow[];
}

/** Grava um uso; o banco baixa o saldo do crédito na mesma transação. */
export async function addCreditUse(
  userId: string,
  u: Omit<CreditUseRow, "id">,
): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("credit_uses").insert({ ...u, user_id: userId });
  if (!error) return null;
  // Saldo gasto entre abrir a tela e salvar (o banco confere de novo).
  if (/Saldo do crédito insuficiente/.test(error.message))
    return "O saldo do crédito mudou. Abra a passagem de novo e confira.";
  throw new Error(`Falha ao usar o crédito: ${error.message}`);
}

/** Desfaz um uso; o banco devolve o saldo ao crédito. */
export async function deleteCreditUse(userId: string, id: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("credit_uses").delete().eq("id", id).eq("user_id", userId);
  if (error) throw new Error(`Falha ao desfazer o uso do crédito: ${error.message}`);
}
