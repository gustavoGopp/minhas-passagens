/** Os próximos voos à venda para quem perdeu o seu (linhas 12 e 13). Lógica pura. */
import { airportTimeZone } from "@/lib/airports";
import type { Offer } from "@/lib/prices/types";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { localToUtc, utcToLocal } from "@/lib/trips/time";

const MAX_VOOS = 3;
/** O check-in fecha 1 hora antes: o que sai antes disso não dá mais. */
const ANTECEDENCIA_MS = 60 * 60_000;

export function escolherVoos(
  ofertas: Offer[],
  perdido: Pick<FlightRow, "airline" | "origin" | "departs_at">,
  now: string,
): Offer[] {
  const tz = airportTimeZone(perdido.origin) ?? DEFAULT_TZ;
  const cancelado = utcToLocal(perdido.departs_at, tz).slice(0, 16);
  const local = (o: Offer) => `${o.date}T${o.time}`;
  // Os mais perto do horário perdido: quem ia às 19h não quer saber do voo das 6h.
  const distancia = (o: Offer) =>
    Math.abs(Date.parse(localToUtc(local(o), tz)) - Date.parse(perdido.departs_at));
  const vistos = new Set<string>();
  return ofertas
    .filter((o) => {
      if (Date.parse(localToUtc(local(o), tz)) < Date.parse(now) + ANTECEDENCIA_MS) return false;
      if (o.airline === perdido.airline && local(o) === cancelado) return false;
      const chave = `${o.airline} ${local(o)}`;
      return !vistos.has(chave) && vistos.add(chave);
    })
    .sort((a, b) => distancia(a) - distancia(b))
    .slice(0, MAX_VOOS)
    .sort((a, b) => local(a).localeCompare(local(b)));
}
