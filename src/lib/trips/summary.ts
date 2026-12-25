import { airportTimeZone } from "@/lib/airports";
import { MONTH_NAMES } from "@/lib/calendar/grid";
import { emUso, type SemUso } from "./sem-uso";
import { utcToLocal } from "./time";
export interface FlightLike {
  id: string;
  booking_id: string;
  departs_at: string;
  arrives_at: string | null;
  sem_uso?: SemUso | null;
}

export interface BookingLike {
  id: string;
  status: "active" | "cancelled" | "rebooked";
  amount_cents: number | null;
  miles: number | null;
  taxes_cents: number | null;
  purchased_on: string | null;
  currency: string;
}

/** Trechos ativos que ainda não terminaram, também os que a pessoa não vai usar. */
export function naoTerminados<F extends FlightLike>(
  flights: F[],
  bookings: Map<string, BookingLike>,
  nowIso: string,
): F[] {
  const now = Date.parse(nowIso);
  return flights
    .filter((f) => bookings.get(f.booking_id)?.status === "active")
    .filter((f) => Date.parse(f.arrives_at ?? f.departs_at) >= now)
    .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
}

/** Os próximos trechos que a pessoa vai fazer, em ordem de partida. */
export const upcomingFlights = <F extends FlightLike>(
  flights: F[],
  bookings: Map<string, BookingLike>,
  nowIso: string,
): F[] => naoTerminados(flights, bookings, nowIso).filter(emUso);

/**
 * Trechos que ainda não terminaram, de qualquer situação, em ordem de partida. Só para a
 * lista de Passagens: a cancelada ou remarcada antes da data continua à vista, com a
 * nota da situação, para registrar o reembolso ou reativar.
 */
export function futureFlights<F extends FlightLike>(flights: F[], nowIso: string): F[] {
  const now = Date.parse(nowIso);
  return flights
    .filter((f) => Date.parse(f.arrives_at ?? f.departs_at) >= now)
    .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
}

export function pastFlights<F extends FlightLike>(flights: F[], nowIso: string): F[] {
  const now = Date.parse(nowIso);
  return flights
    .filter((f) => Date.parse(f.arrives_at ?? f.departs_at) < now)
    .sort((a, b) => b.departs_at.localeCompare(a.departs_at));
}

export interface MonthSpend {
  month: string; // YYYY-MM
  cents: number;
  miles: number;
}

/**
 * Gasto por mês pela data da compra (competência combinada na entrevista).
 * Dinheiro e milhas ficam separados; taxas de emissões com milhas entram em dinheiro.
 * Canceladas não entram (reembolsos chegam no M4).
 */
export function monthlySpend(bookings: BookingLike[]): MonthSpend[] {
  const map = new Map<string, MonthSpend>();
  for (const b of bookings) {
    if (b.status === "cancelled" || !b.purchased_on) continue;
    if (b.currency !== "BRL" && !b.miles) continue;
    const month = b.purchased_on.slice(0, 7);
    const cur = map.get(month) ?? { month, cents: 0, miles: 0 };
    if (b.currency === "BRL") cur.cents += (b.amount_cents ?? 0) + (b.taxes_cents ?? 0);
    cur.miles += b.miles ?? 0;
    map.set(month, cur);
  }
  return [...map.values()].sort((a, b) => b.month.localeCompare(a.month));
}

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

/** Valor na moeda em que foi pago: reais como "R$ 1.234,56"; as demais com o código ("USD 500,00"). */
export function formatMoney(cents: number, currency: string): string {
  if (currency === "BRL") return formatBRL(cents);
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency,
      currencyDisplay: "code",
    }).format(cents / 100);
  } catch {
    // Código que o navegador não reconhece como moeda.
    return `${currency} ${(cents / 100).toFixed(2).replace(".", ",")}`;
  }
}

/**
 * Agrupa trechos pelo ano local da partida, mantendo a ordem. A tela mostra o
 * ano como título quando há mais de um ano, ou quando não é o ano atual.
 */
export function groupByLocalYear<T extends { origin: string; departs_at: string }>(
  list: T[],
): { year: number; items: T[] }[] {
  const out: { year: number; items: T[] }[] = [];
  for (const f of list) {
    const year = Number(
      utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? "America/Sao_Paulo").slice(0, 4),
    );
    const last = out[out.length - 1];
    if (last && last.year === year) last.items.push(f);
    else out.push({ year, items: [f] });
  }
  return out;
}

/**
 * Agrupa por mês, no horário local do aeroporto de partida, mantendo a ordem da lista
 * (lista de Passagens). O ano só entra no rótulo quando não é o ano de agora.
 */
export function groupByLocalMonth<T extends { origin: string; departs_at: string }>(
  list: T[],
  anoAtual: number,
): { mes: string; rotulo: string; items: T[] }[] {
  const out: { mes: string; rotulo: string; items: T[] }[] = [];
  for (const f of list) {
    const mes = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? "America/Sao_Paulo").slice(
      0,
      7,
    );
    const last = out[out.length - 1];
    if (last && last.mes === mes) {
      last.items.push(f);
      continue;
    }
    const ano = Number(mes.slice(0, 4));
    const nome = MONTH_NAMES[Number(mes.slice(5, 7)) - 1];
    out.push({ mes, rotulo: ano === anoAtual ? nome : `${nome} de ${ano}`, items: [f] });
  }
  return out;
}
