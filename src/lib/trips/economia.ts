/**
 * Quanto as compras do ano economizaram diante do preço do meio do trecho no dia da compra
 * (exemplos 14 a 16, aprovados pelo dono em 26/12/2026). Compra sem histórico que baste não
 * conta, nem a favor nem contra. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import type { Comparador } from "@/lib/prices/historico";
import { economiaDaCompra } from "@/lib/prices/opiniao";
import { isBus } from "./airlines";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "./draft";
import { valorDa } from "./reports";
import { emUso } from "./sem-uso";
import { utcToLocal } from "./time";

export interface CompraComparada {
  id: string;
  /** "CGH → SDU"; ida e volta juntas: "CGH → SDU → CGH". */
  rota: string;
  data: string;
  cents: number;
  frase: string;
}

export function economiaDoAno(
  ano: string,
  bookings: BookingRow[],
  flights: FlightRow[],
  comparador: Pick<Comparador, "historico" | "pertoDeFeriado">,
): { totalCents: number; compras: CompraComparada[] } {
  const compras = bookings.flatMap((b): CompraComparada[] => {
    const dia = b.purchased_on;
    const pago = valorDa(b);
    if (!dia?.startsWith(`${ano}-`) || !pago || b.currency !== "BRL") return [];
    if (b.status !== "active" || b.channel === "miles") return [];
    const voos = flights
      .filter((f) => f.booking_id === b.id)
      .sort((x, y) => x.departs_at.localeCompare(y.departs_at));
    if (!voos.length || voos.some((f) => isBus(f.airline) || !emUso(f))) return [];
    const trechos = voos.map((f) => ({
      data: utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ).slice(0, 10),
      historico: comparador.historico(f, dia),
    }));
    const economia = economiaDaCompra(
      pago,
      dia,
      trechos.map((t) => ({ ...t, pertoDeFeriado: comparador.pertoDeFeriado(t.data) })),
    );
    if (!economia) return [];
    const rota = voos.reduce(
      (r, f, i) =>
        (i && voos[i - 1].destination !== f.origin ? `${r}, ${f.origin}` : r) +
        ` → ${f.destination}`,
      voos[0].origin,
    );
    return [{ id: b.id, rota, data: trechos[0].data.split("-").reverse().join("/"), ...economia }];
  });
  return { totalCents: compras.reduce((t, c) => t + c.cents, 0), compras };
}
