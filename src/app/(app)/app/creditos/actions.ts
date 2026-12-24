"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import {
  addCredit,
  addCreditUse,
  deleteCredit,
  deleteCreditUse,
  listCreditUses,
  listCredits,
  setCreditRemaining,
} from "@/lib/trips/credits-repo";
import { devolverVoucher, tomarVoucher } from "@/lib/mail/importacao";
import { creditoDoVoucher } from "@/lib/mail/voucher";
import { parseMoney } from "@/lib/trips/money";
import { getTrip } from "@/lib/trips/repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { isRealDate, utcToLocal } from "@/lib/trips/time";
import { problemaNoUso } from "@/lib/trips/uso-de-credito";

export interface CreditFormState {
  ok?: boolean;
  error?: string;
}

const date = z.string().refine(isRealDate, "Data inválida");

function refresh(bookingId?: string | null) {
  revalidatePath("/app");
  revalidatePath("/app/creditos");
  revalidatePath("/app/gastos");
  if (bookingId) revalidatePath(`/app/passagens/${bookingId}`);
}

export async function addCreditAction(
  _prev: CreditFormState,
  fd: FormData,
): Promise<CreditFormState> {
  const user = await getCurrentUser();
  const parsed = z
    .object({
      kind: z.enum(["refund", "credit"]),
      booking_id: z.uuid().or(z.literal("")),
      provider: z.string().trim().max(80),
      amount: z.string(),
      issued_on: date,
      expires_on: date.or(z.literal("")),
      notes: z.string().trim().max(1000),
    })
    .safeParse({
      kind: fd.get("kind"),
      booking_id: fd.get("booking_id") ?? "",
      provider: fd.get("provider") ?? "",
      amount: fd.get("amount") ?? "",
      issued_on: fd.get("issued_on"),
      expires_on: fd.get("expires_on") ?? "",
      notes: fd.get("notes") ?? "",
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const amount = parseMoney(parsed.data.amount);
  if (!amount.ok) return { error: amount.message };
  const cents = amount.cents;
  if (cents == null || cents === 0) return { error: "Informe o valor." };
  const d = parsed.data;
  // Reembolso ou crédito de uma passagem em outra moeda fica nessa moeda, para
  // não ser descontado dos gastos em reais.
  const linked = d.booking_id ? await getTrip(user.id, d.booking_id) : null;
  await addCredit(user.id, {
    kind: d.kind,
    booking_id: d.booking_id || null,
    provider: d.provider || null,
    amount_cents: cents,
    remaining_cents: d.kind === "credit" ? cents : null,
    currency: linked?.booking.currency ?? "BRL",
    issued_on: d.issued_on,
    expires_on: d.kind === "credit" && d.expires_on ? d.expires_on : null,
    notes: d.notes || null,
  });
  refresh(d.booking_id);
  return { ok: true };
}

/** O voucher lido do Gmail vira um crédito, com o valor e a validade do e-mail. */
export async function guardarVoucherAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  const voucher = await tomarVoucher(user.id, id);
  if (voucher) {
    try {
      await addCredit(user.id, creditoDoVoucher(voucher));
    } catch (e) {
      await devolverVoucher(user.id, id);
      throw e;
    }
  }
  refresh();
}

export async function descartarVoucherAction(fd: FormData) {
  const user = await getCurrentUser();
  await tomarVoucher(user.id, z.uuid().parse(fd.get("id")));
  refresh();
}

export async function updateRemainingAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  const remaining = parseMoney(String(fd.get("remaining") ?? ""));
  // Valor ilegível ou vazio: não grava nada (o campo volta ao saldo anterior).
  if (!remaining.ok || remaining.cents == null) return;
  const cents = remaining.cents;
  await setCreditRemaining(user.id, id, cents);
  refresh();
}

export async function deleteCreditAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  await deleteCredit(user.id, id);
  refresh(String(fd.get("booking_id") ?? "") || null);
}

/** "Paguei com crédito" (issue 124): usa parte de um crédito para pagar uma passagem. */
export async function usarCreditoAction(
  _prev: CreditFormState,
  fd: FormData,
): Promise<CreditFormState> {
  const user = await getCurrentUser();
  const ids = z
    .object({ booking_id: z.uuid(), credit_id: z.uuid() })
    .safeParse({ booking_id: fd.get("booking_id"), credit_id: fd.get("credit_id") });
  if (!ids.success) return { error: "Escolha o crédito usado." };
  const valor = parseMoney(String(fd.get("amount") ?? ""));
  if (!valor.ok) return { error: valor.message };
  const [trip, credits, usos] = await Promise.all([
    getTrip(user.id, ids.data.booking_id),
    listCredits(user.id),
    listCreditUses(user.id),
  ]);
  const credit = credits.find((c) => c.id === ids.data.credit_id);
  if (!trip || !credit) return { error: "Passagem ou crédito não encontrado." };
  const problema = problemaNoUso({
    booking: trip.booking,
    credit,
    usos,
    valorCents: valor.cents ?? 0,
    hoje: utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10),
  });
  if (problema) return { error: problema };
  const erro = await addCreditUse(user.id, {
    credit_id: credit.id,
    booking_id: trip.booking.id,
    amount_cents: valor.cents!,
  });
  if (erro) return { error: erro };
  refresh(trip.booking.id);
  return { ok: true };
}

export async function desfazerUsoAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  await deleteCreditUse(user.id, id);
  refresh(String(fd.get("booking_id") ?? "") || null);
}
