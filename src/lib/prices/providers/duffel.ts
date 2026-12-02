import { z } from "zod";
import type { Offer } from "../types";
import {
  isoDurationMinutes,
  precoValido,
  ProviderAuthError,
  searchByDate,
  splitLocal,
  toCents,
  type FetchLike,
  type PriceProvider,
  type PriceSearch,
} from "./types";

const API = "https://api.duffel.com";

// Resposta conferida na entrada (M6). Campos que o app não usa passam sem olhar.
const codigoSchema = z.looseObject({ iata_code: z.string().optional() });
const ofertaSchema = z.looseObject({
  // Sem preço: oferta pulada. Preço fora do formato: recusado (precoValido).
  total_amount: z.unknown().optional(),
  total_currency: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .optional(),
  owner: codigoSchema.optional(),
  slices: z
    .array(
      z.looseObject({
        duration: z.string().nullish(),
        segments: z
          .array(
            z.looseObject({
              departing_at: z.string().optional(),
              origin: codigoSchema.optional(),
              destination: codigoSchema.optional(),
              marketing_carrier: codigoSchema.optional(),
              marketing_carrier_flight_number: z.string().optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});
const respostaSchema = z.looseObject({
  data: z.looseObject({ offers: z.array(ofertaSchema).optional() }).optional(),
});

function headers(key: string) {
  return {
    Authorization: `Bearer ${key}`,
    "Duffel-Version": "v2",
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

/** Normaliza offers de `POST /air/offer_requests` (horários locais, sem fuso). */
export function parseDuffel(json: unknown, q: PriceSearch): Offer[] {
  const lido = respostaSchema.safeParse(json);
  if (!lido.success) throw new Error("Duffel: resposta fora do formato");
  const offers = lido.data.data?.offers ?? [];
  const out: Offer[] = [];
  for (const o of offers) {
    const slice = o.slices?.[0];
    const segs = slice?.segments ?? [];
    const first = segs[0];
    const lastSeg = segs[segs.length - 1];
    const local = first?.departing_at ? splitLocal(first.departing_at) : null;
    if (!local || o.total_amount == null || o.total_amount === "") continue;
    const price = precoValido(o.total_amount, "Duffel", true);
    const airline = (first.marketing_carrier?.iata_code ?? o.owner?.iata_code ?? "").toUpperCase();
    out.push({
      date: local.date,
      time: local.time,
      origin: (first.origin?.iata_code ?? q.origin).toUpperCase(),
      destination: (lastSeg?.destination?.iata_code ?? q.destination).toUpperCase(),
      airline,
      flightNumber: first.marketing_carrier_flight_number
        ? `${airline} ${first.marketing_carrier_flight_number}`
        : null,
      priceCents: toCents(price),
      currency: (o.total_currency ?? "BRL").toUpperCase(),
      transfers: Math.max(0, segs.length - 1),
      durationMin: isoDurationMinutes(slice?.duration),
      foundAt: new Date().toISOString(),
    });
  }
  return out;
}

export function duffel(): PriceProvider {
  return {
    id: "duffel",
    name: "Duffel",
    async search(q, key, f: FetchLike = fetch) {
      return searchByDate(
        q.dates,
        async (date) => {
          const res = await f(
            `${API}/air/offer_requests?return_offers=true&supplier_timeout=20000`,
            {
              method: "POST",
              headers: headers(key),
              body: JSON.stringify({
                data: {
                  slices: [{ origin: q.origin, destination: q.destination, departure_date: date }],
                  passengers: [{ type: "adult" }],
                  cabin_class: "economy",
                  max_connections: q.directOnly ? 0 : 1,
                },
              }),
              signal: AbortSignal.timeout(30_000),
            },
          );
          if (res.status === 401 || res.status === 403)
            throw new ProviderAuthError("Chave inválida");
          if (!res.ok) throw new Error(`Duffel respondeu ${res.status}`);
          return parseDuffel(await res.json(), q);
        },
        2,
      );
    },
    async validateKey(key, f: FetchLike = fetch) {
      try {
        const res = await f(`${API}/air/airlines?limit=1`, {
          headers: headers(key),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 401 || res.status === 403)
          return { ok: false, invalid: true, message: "Chave inválida." };
        return res.ok
          ? { ok: true }
          : { ok: false, invalid: false, message: `Duffel respondeu ${res.status}.` };
      } catch {
        return { ok: false, invalid: false, message: "Não foi possível falar com a Duffel." };
      }
    },
  };
}
