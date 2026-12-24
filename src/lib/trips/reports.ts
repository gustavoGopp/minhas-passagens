import { airlineName, CHANNELS, isBus } from "./airlines";
import type { BookingRow, FlightRow } from "./draft";
import type { CreditRow, CreditUseRow } from "./rules";

export interface SpendLine {
  label: string;
  cents: number;
  miles: number;
  count: number;
}

/**
 * O valor que a tela da passagem mostra (tabela do dono de 16/12, issue 116): compra
 * com milhas conta as taxas; compra com dinheiro conta o valor pago. O outro campo,
 * escondido no formulário, nunca entra na soma.
 */
export const valorDa = (b: BookingRow) => (b.channel === "miles" ? b.taxes_cents : b.amount_cents);
const cashOf = (b: BookingRow) => valorDa(b) ?? 0;

/** Passagem em reais sem o valor que a tela mostraria (issue 120): fica fora da soma. */
export const semValor = (b: BookingRow) => b.currency === "BRL" && valorDa(b) == null;

function group(bookings: BookingRow[], keyOf: (b: BookingRow) => string): SpendLine[] {
  const map = new Map<string, SpendLine>();
  for (const b of bookings) {
    // Dinheiro só em reais; milhas contam sempre (a taxa pode ter sido paga em outra moeda).
    if (b.status === "cancelled" || (b.currency !== "BRL" && !b.miles)) continue;
    const label = keyOf(b);
    const cur = map.get(label) ?? { label, cents: 0, miles: 0, count: 0 };
    cur.cents += b.currency === "BRL" ? cashOf(b) : 0;
    cur.miles += b.miles ?? 0;
    cur.count += 1;
    map.set(label, cur);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}

export interface CurrencyLine {
  currency: string;
  cents: number;
  count: number;
}

/**
 * Passagens pagas em outra moeda, que ficam fora de todas as somas em reais.
 * A tela de Gastos mostra uma linha à parte com elas.
 */
export function otherCurrencyTotals(bookings: BookingRow[]): CurrencyLine[] {
  const map = new Map<string, CurrencyLine>();
  for (const b of bookings) {
    if (b.status === "cancelled" || b.currency === "BRL") continue;
    const cur = map.get(b.currency) ?? { currency: b.currency, cents: 0, count: 0 };
    cur.cents += cashOf(b);
    cur.count += 1;
    map.set(b.currency, cur);
  }
  return [...map.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export const spendByAirline = (b: BookingRow[]) => group(b, (x) => airlineName(x.airline));
export const spendByChannel = (b: BookingRow[]) =>
  group(b, (x) => CHANNELS.find((c) => c.code === x.channel)?.name ?? x.channel);
export const spendByTag = (b: BookingRow[]) =>
  group(b, (x) => (x.tag === "work" ? "Trabalho" : "Pessoal"));

export interface MonthLine {
  month: string;
  cents: number;
  refundsCents: number;
  /** Parte das compras do mês paga com crédito (issue 124). */
  creditCents: number;
  netCents: number;
  miles: number;
  /** Passagens do mês sem valor, que ficam fora da soma. */
  semValor: number;
}

/**
 * Gasto por mês da compra menos reembolsos em dinheiro no mês em que foram recebidos
 * e menos o crédito usado no mês da compra que ele pagou (opção A do dono, 16/12).
 */
export function spendByMonth(
  bookings: BookingRow[],
  credits: CreditRow[] = [],
  usos: CreditUseRow[] = [],
): MonthLine[] {
  const map = new Map<string, MonthLine>();
  const get = (month: string) => {
    const cur = map.get(month) ?? {
      month,
      cents: 0,
      refundsCents: 0,
      creditCents: 0,
      netCents: 0,
      miles: 0,
      semValor: 0,
    };
    map.set(month, cur);
    return cur;
  };
  for (const b of bookings) {
    if (!b.purchased_on || (b.currency !== "BRL" && !b.miles)) continue;
    // Canceladas continuam no mês da compra: o dinheiro saiu; o reembolso entra separado.
    const m = get(b.purchased_on.slice(0, 7));
    if (semValor(b)) m.semValor += 1;
    m.cents += b.currency === "BRL" ? cashOf(b) : 0;
    m.miles += b.miles ?? 0;
  }
  for (const c of credits) {
    if (c.kind !== "refund" || c.currency !== "BRL") continue;
    get(c.issued_on.slice(0, 7)).refundsCents += c.amount_cents;
  }
  const porId = new Map(bookings.map((b) => [b.id, b]));
  const creditos = new Map(credits.map((c) => [c.id, c]));
  for (const u of usos) {
    const b = porId.get(u.booking_id);
    if (!b?.purchased_on || b.currency !== "BRL" || creditos.get(u.credit_id)?.currency !== "BRL")
      continue;
    get(b.purchased_on.slice(0, 7)).creditCents += u.amount_cents;
  }
  for (const m of map.values()) m.netCents = m.cents - m.refundsCents - m.creditCents;
  return [...map.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export interface RouteLine {
  route: string;
  legs: number;
  avgCents: number;
  /** Trechos de ônibus ficam numa linha à parte: a média não mistura os dois (issue 128). */
  onibus?: true;
}

/**
 * Preço médio pago por trecho em cada rota. O valor da reserva é dividido
 * igualmente entre os trechos (aproximação útil para ida e volta).
 */
export function averageByRoute(bookings: BookingRow[], flights: FlightRow[]): RouteLine[] {
  const byBooking = new Map<string, FlightRow[]>();
  for (const f of flights) byBooking.set(f.booking_id, [...(byBooking.get(f.booking_id) ?? []), f]);
  const acc = new Map<string, { route: string; onibus: boolean; sum: number; legs: number }>();
  for (const b of bookings) {
    if (b.status === "cancelled" || b.channel === "miles" || b.amount_cents == null) continue;
    // Só reais: a média de uma rota não mistura moedas.
    if (b.currency !== "BRL") continue;
    const legs = byBooking.get(b.id) ?? [];
    if (!legs.length) continue;
    const share = b.amount_cents / legs.length;
    for (const f of legs) {
      const route = `${f.origin}→${f.destination}`;
      const onibus = isBus(f.airline);
      const k = `${route}|${onibus}`;
      const cur = acc.get(k) ?? { route, onibus, sum: 0, legs: 0 };
      cur.sum += share;
      cur.legs += 1;
      acc.set(k, cur);
    }
  }
  return [...acc.values()]
    .map((v) => ({
      route: v.route,
      legs: v.legs,
      avgCents: Math.round(v.sum / v.legs),
      ...(v.onibus ? { onibus: true as const } : {}),
    }))
    .sort((a, b) => b.legs - a.legs);
}

/** Saldo em reais dos créditos ativos (não vencidos) por fornecedor. */
export function creditBalances(credits: CreditRow[], todayIso: string): SpendLine[] {
  const map = new Map<string, SpendLine>();
  for (const c of credits) {
    if (c.kind !== "credit" || c.currency !== "BRL") continue;
    if (c.expires_on && c.expires_on < todayIso) continue;
    const left = c.remaining_cents ?? c.amount_cents;
    if (left <= 0) continue;
    const label = c.provider ?? "Sem fornecedor";
    const cur = map.get(label) ?? { label, cents: 0, miles: 0, count: 0 };
    cur.cents += left;
    cur.count += 1;
    map.set(label, cur);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}
