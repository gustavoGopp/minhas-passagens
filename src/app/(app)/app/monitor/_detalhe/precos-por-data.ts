import "server-only";
import { caminhoDaCompra } from "@/lib/comprar/link";
import { googleFlightsUrlFor } from "@/lib/prices/buy-link";
import { datasComOnibus } from "@/lib/prices/onibus-no-dia";
import { listObservations, type MonitorRow } from "@/lib/prices/repo";
import { aindaVaiSair } from "@/lib/prices/ultimo-preco";
import { listTrips } from "@/lib/trips/repo";
import type { PrecoDoDia } from "./_partes/precos";

/** Um preço por data (o menor de cada uma), com o link de compra e o ônibus do dia. */
export async function precosPorData(
  userId: string,
  m: MonitorRow,
  checkId: string | undefined,
  now: string,
) {
  if (!checkId) return [];
  const [obs, trips] = await Promise.all([
    listObservations(userId, m.id, checkId),
    // O ônibus de quem usa o app não interessa à passagem de outra pessoa.
    m.para === null ? listTrips(userId) : { bookings: [], flights: [] },
  ]);
  const situacao = new Map(trips.bookings.map((b) => [b.id, b.status]));
  const onibus = datasComOnibus(
    trips.flights.map((f) => ({ ...f, status: situacao.get(f.booking_id) ?? "" })),
    m,
    now,
  );
  const porData = new Map<string, PrecoDoDia>();
  for (const o of obs) {
    if (porData.has(o.flight_date) || !aindaVaiSair(o.departs_local, m.origin, now)) continue;
    const url = googleFlightsUrlFor({
      bookingUrl: o.booking_url,
      origin: m.origin,
      destination: m.destination,
      date: o.flight_date,
    });
    const comprar = o.transfers
      ? null
      : caminhoDaCompra({
          origin: m.origin,
          destination: m.destination,
          date: o.flight_date,
          time: o.departs_local.slice(11, 16),
          airline: o.airline,
          flightNumber: o.flight_number,
          cents: o.price_cents,
          monitorId: m.id,
        });
    porData.set(o.flight_date, { o, url, comprar, onibus: onibus.has(o.flight_date) });
  }
  return [...porData.values()];
}
