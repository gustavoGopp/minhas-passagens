import type { BookingRow } from "./draft";
import { valorDa } from "./reports";
import type { CreditRow, CreditUseRow } from "./rules";
import { formatBRL } from "./summary";

/**
 * "Paguei com crédito" (issue 124, opção A aprovada pelo dono em 16/12): que crédito
 * pode pagar qual passagem e quanto. O banco também recusa saldo insuficiente e
 * reembolso (migração 20261217120000_creditos_usados.sql); aqui a recusa vem antes,
 * com mensagem em português.
 */

const saldoDe = (c: CreditRow) => c.remaining_cents ?? c.amount_cents;
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** Quanto desta passagem já foi pago com crédito. */
export const jaPagoComCredito = (booking: BookingRow, usos: readonly CreditUseRow[]) =>
  usos.filter((u) => u.booking_id === booking.id).reduce((n, u) => n + u.amount_cents, 0);

/** Créditos que podem pagar esta passagem: em reais, válidos, com saldo, de outra passagem. */
export function creditosParaUsar(credits: CreditRow[], booking: BookingRow, hoje: string) {
  return credits.filter(
    (c) =>
      c.kind === "credit" &&
      c.currency === "BRL" &&
      !(c.expires_on && c.expires_on < hoje) &&
      saldoDe(c) > 0 &&
      c.booking_id !== booking.id,
  );
}

/** Valor que o formulário sugere: o menor entre o saldo e o que falta pagar. */
export function valorSugerido(
  booking: BookingRow,
  credit: CreditRow,
  usos: readonly CreditUseRow[],
) {
  const falta = (valorDa(booking) ?? 0) - jaPagoComCredito(booking, usos);
  return Math.max(0, Math.min(saldoDe(credit), falta));
}

/** Por que este uso não pode ser gravado, ou `null` se pode. */
export function problemaNoUso(u: {
  booking: BookingRow;
  credit: CreditRow;
  usos: readonly CreditUseRow[];
  valorCents: number;
  hoje: string;
}): string | null {
  const { booking, credit, valorCents } = u;
  if (credit.kind !== "credit") return "Reembolso já voltou em dinheiro: só crédito paga passagem.";
  if (credit.expires_on && credit.expires_on < u.hoje)
    return `Este crédito venceu em ${dataBr(credit.expires_on)}.`;
  if (credit.currency !== "BRL" || booking.currency !== "BRL")
    return "Só dá para usar crédito em reais numa passagem em reais.";
  if (credit.booking_id === booking.id) return "Este crédito veio desta mesma passagem.";
  const valor = valorDa(booking);
  if (valor == null) return "Preencha o valor pago da passagem antes de usar um crédito.";
  if (!(valorCents > 0)) return "Informe o valor usado do crédito.";
  if (valorCents > saldoDe(credit))
    return `O crédito tem só ${formatBRL(saldoDe(credit))} de saldo.`;
  const ja = jaPagoComCredito(booking, u.usos);
  if (ja + valorCents > valor)
    return ja
      ? `A passagem custou ${formatBRL(valor)}; já há ${formatBRL(ja)} pago com crédito.`
      : `A passagem custou ${formatBRL(valor)}.`;
  return null;
}

/**
 * Texto da confirmação ao apagar um crédito. Apagar leva junto os usos dele, e a
 * compra paga com o crédito volta a contar inteira em Gastos: decisão do dono em
 * 17/12 (revisão do PR 165) é permitir, avisando.
 */
export function confirmacaoAoApagar(c: CreditRow, usos: readonly CreditUseRow[]) {
  const deste = usos.filter((u) => u.credit_id === c.id);
  const sempre = "Não dá para desfazer.";
  if (!deste.length) return `Apagar este registro? ${sempre}`;
  const total = formatBRL(deste.reduce((n, u) => n + u.amount_cents, 0));
  const n = new Set(deste.map((u) => u.booking_id)).size;
  const quais = n === 1 ? "de uma passagem" : `de ${n} passagens`;
  const volta = n === 1 ? "essa passagem inteira" : "essas passagens inteiras";
  return `Este crédito pagou ${total} ${quais}. Se apagar, Gastos volta a contar ${volta}. Apagar mesmo? ${sempre}`;
}
