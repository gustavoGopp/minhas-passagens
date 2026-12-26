import { z } from "zod";
import { safeBuyUrl } from "../buy-link";
import type { Offer } from "../types";
import {
  precoValido,
  ProviderAuthError,
  searchByDate,
  splitLocal,
  toCents,
  type OpiniaoDoGoogle,
  type FetchLike,
  type PriceProvider,
  type PriceSearch,
} from "./types";

// Resposta conferida na entrada (M6). Campos que o app não usa passam sem olhar.
const aeroportoSchema = z.looseObject({ id: z.string().nullish(), time: z.string().nullish() });
const itinerarioSchema = z.looseObject({
  flights: z
    .array(
      z.looseObject({
        departure_airport: aeroportoSchema.nullish(),
        arrival_airport: aeroportoSchema.nullish(),
        flight_number: z.string().nullish(),
      }),
    )
    .nullish(),
  total_duration: z.number().nullish(),
  // Sem preço: voo pulado. Preço que não é número finito e positivo: recusado.
  price: z.unknown().nullish(),
});
const respostaSchema = z.looseObject({
  best_flights: z.array(itinerarioSchema).nullish(),
  other_flights: z.array(itinerarioSchema).nullish(),
  search_metadata: z.looseObject({ google_flights_url: z.unknown().nullish() }).nullish(),
});

export function serpUrl(
  q: { origin: string; destination: string; date: string; directOnly: boolean },
  key: string,
) {
  const p = new URLSearchParams({
    engine: "google_flights",
    departure_id: q.origin,
    arrival_id: q.destination,
    outbound_date: q.date,
    type: "2", // só ida
    currency: "BRL",
    hl: "pt",
    gl: "br",
    api_key: key,
  });
  if (q.directOnly) p.set("stops", "1");
  return `https://serpapi.com/search.json?${p}`;
}

/** Normaliza `best_flights` + `other_flights` do Google Flights (preço total em BRL). */
export function parseSerpApi(json: unknown, q: PriceSearch): Offer[] {
  const lido = respostaSchema.safeParse(json);
  if (!lido.success) throw new Error("SerpApi: resposta fora do formato");
  const body = lido.data;
  // Um link por busca (por data): a página do Google Flights com os mesmos filtros.
  const gfUrl =
    typeof body.search_metadata?.google_flights_url === "string"
      ? safeBuyUrl(body.search_metadata.google_flights_url)
      : null;
  const out: Offer[] = [];
  for (const it of [...(body.best_flights ?? []), ...(body.other_flights ?? [])]) {
    const legs = it.flights ?? [];
    const first = legs[0];
    const last = legs[legs.length - 1];
    const local = first?.departure_airport?.time ? splitLocal(first.departure_airport.time) : null;
    if (!local || it.price == null) continue;
    const price = precoValido(it.price, "SerpApi");
    const fn = first.flight_number?.trim() ?? null;
    out.push({
      date: local.date,
      time: local.time,
      origin: (first.departure_airport?.id ?? q.origin).toUpperCase(),
      destination: (last?.arrival_airport?.id ?? q.destination).toUpperCase(),
      airline: (fn?.split(/\s+/)[0] ?? "").toUpperCase(),
      flightNumber: fn,
      priceCents: toCents(price),
      currency: "BRL",
      transfers: Math.max(0, legs.length - 1),
      durationMin: it.total_duration ?? null,
      foundAt: new Date().toISOString(),
      bookingUrl: gfUrl,
    });
  }
  return out;
}

const reais = z.number().positive().finite();
const opiniaoSchema = z.object({
  price_level: z
    .string()
    .regex(/^[a-z]{1,20}$/i)
    .nullish()
    .catch(null),
  typical_price_range: z
    .tuple([reais, reais])
    .refine(([de, ate]) => de <= ate)
    .nullish()
    .catch(null),
  // [segundos desde 1970, preço]. Um ponto fora do formato derruba só a lista.
  price_history: z
    .array(z.tuple([z.number().int().min(1_000_000_000).max(9_999_999_999), reais]))
    .max(400)
    .nullish()
    .catch(null),
});

/**
 * `price_insights`: vem quando o Google tem o que dizer. É um extra: ausente ou fora do
 * formato fica sem opinião, e nunca atrapalha a leitura dos preços.
 */
export function lerOpiniao(json: unknown): OpiniaoDoGoogle | null {
  const lido = z.object({ price_insights: opiniaoSchema }).safeParse(json);
  if (!lido.success) return null;
  const { price_level, typical_price_range: faixa, price_history } = lido.data.price_insights;
  if (!price_level && !faixa && !price_history?.length) return null;
  return {
    faixa: faixa ? { deCents: toCents(faixa[0]), ateCents: toCents(faixa[1]) } : null,
    nivel: price_level?.toLowerCase() ?? null,
    historico: (price_history ?? []).map(([s, preco]) => ({
      dia: new Date(s * 1000).toISOString().slice(0, 10),
      centavos: toCents(preco),
    })),
  };
}

export function serpapi(): PriceProvider {
  return {
    id: "serpapi",
    name: "SerpApi (Google Flights)",
    async search(q, key, f: FetchLike = fetch) {
      const opinioes = new Map<string, OpiniaoDoGoogle>();
      const r = await searchByDate(
        q.dates,
        async (date) => {
          const res = await f(serpUrl({ ...q, date }, key), {
            signal: AbortSignal.timeout(30_000),
          });
          if (res.status === 401 || res.status === 403)
            throw new ProviderAuthError("Chave inválida");
          if (!res.ok) throw new Error(`SerpApi respondeu ${res.status}`);
          const json: unknown = await res.json();
          const offers = parseSerpApi(json, q);
          const opiniao = lerOpiniao(json);
          if (opiniao) opinioes.set(date, opiniao);
          return offers;
        },
        2,
      );
      return { ...r, opinioes };
    },
    async validateKey(key, f: FetchLike = fetch) {
      // account.json não consome buscas.
      try {
        const res = await f(`https://serpapi.com/account.json?api_key=${encodeURIComponent(key)}`, {
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 401 || res.status === 403)
          return { ok: false, invalid: true, message: "Chave inválida." };
        return res.ok
          ? { ok: true }
          : { ok: false, invalid: false, message: `SerpApi respondeu ${res.status}.` };
      } catch {
        return { ok: false, invalid: false, message: "Não foi possível falar com a SerpApi." };
      }
    },
  };
}

/**
 * Saldo da conta na SerpApi (account.json não consome busca). Devolve null se a
 * resposta não trouxer o saldo; aí vale só a contagem local.
 */
const saldoSchema = z.object({
  total_searches_left: z.unknown().nullish(),
  plan_searches_left: z.unknown().nullish(),
});

export async function serpapiSearchesLeft(
  key: string,
  f: FetchLike = fetch,
): Promise<number | null> {
  return (await consultarSaldo(key, f)).saldo;
}

/** O mesmo saldo, dizendo também se a SerpApi recusou a chave (tabela 1, issue 119). */
export async function consultarSaldo(
  key: string,
  f: FetchLike = fetch,
): Promise<{ saldo: number | null; chaveRecusada: boolean }> {
  const semSaldo = { saldo: null, chaveRecusada: false };
  try {
    const res = await f(`https://serpapi.com/account.json?api_key=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 || res.status === 403) return { saldo: null, chaveRecusada: true };
    if (!res.ok) return semSaldo;
    const lido = saldoSchema.safeParse(await res.json());
    if (!lido.success) return semSaldo;
    const v = lido.data.total_searches_left ?? lido.data.plan_searches_left;
    return typeof v === "number" && Number.isFinite(v) ? { ...semSaldo, saldo: v } : semSaldo;
  } catch {
    return semSaldo;
  }
}
