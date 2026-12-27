/**
 * As opções de compra de um voo exato no Google Flights (SerpApi, "booking options"):
 * quem vende, por quanto, e o formulário que leva à página de compra. Formato conferido em
 * https://serpapi.com/google-flights-booking-options. O app só abre a página; não compra.
 */
import { z } from "zod";
import { emRecuperacaoJudicial } from "@/lib/comprar/risco";
import { normalizeAirline } from "../filter";
import { ProviderAuthError, toCents, type FetchLike } from "./types";

/** Diferença a partir da qual vale mostrar uma agência ao lado da companhia (dono, 25/12). */
const ECONOMIA_MINIMA = 3000;
const SEM_NOME = "site de venda";
const REDIRECIONADOR = "https://www.google.com/travel/clk/";

const opcaoSchema = z.looseObject({
  together: z
    .looseObject({
      book_with: z.string().nullish(),
      airline: z.boolean().nullish(),
      price: z.unknown().nullish(),
      booking_request: z.looseObject({ url: z.string(), post_data: z.string() }).nullish(),
    })
    .nullish(),
});
const respostaSchema = z.looseObject({ booking_options: z.array(opcaoSchema).nullish() });

export interface VooExato {
  origin: string;
  destination: string;
  /** Data local da partida. */
  date: string;
  /** Companhia e número juntos: "G31001". */
  numero: string;
}

export interface OpcaoDeCompra {
  vendedor: string;
  /** Vendido pela própria companhia aérea. */
  companhia: boolean;
  cents: number;
  /** Endereço e campos do formulário que abre a página de compra. */
  url: string;
  campos: [string, string][];
}

/** "G3" + "G3 1001" ou "1001" → "G31001"; null se não der para montar. */
export function numeroDoVoo(airline: string, flightNumber: string | null): string | null {
  const companhia = normalizeAirline(airline);
  const n = /^(?:[A-Z0-9]{2}\s+|[A-Z][A-Z0-9]|[0-9][A-Z])?(\d{1,4})$/.exec(
    (flightNumber ?? "").trim().toUpperCase(),
  );
  return n && /^[A-Z0-9]{2}$/.test(companhia) ? `${companhia}${n[1]}` : null;
}

export function urlDaCompra(v: VooExato, key: string): string {
  const p = new URLSearchParams({
    engine: "google_flights",
    type: "2", // só ida
    currency: "BRL",
    hl: "pt",
    gl: "br",
    selected_flights_json: JSON.stringify({
      outbound: [
        {
          flight_number: v.numero,
          departure_id: v.origin,
          arrival_id: v.destination,
          date: v.date,
        },
      ],
    }),
    api_key: key,
  });
  return `https://serpapi.com/search.json?${p}`;
}

/** 0: a companhia; 1: agência; 2: agência com risco de quebrar. */
const grupo = (o: OpcaoDeCompra) => (o.companhia ? 0 : emRecuperacaoJudicial(o.vendedor) ? 2 : 1);

/** As opções que o app aceita, por grupo e, em cada um, a mais barata primeiro. */
function opcoesAceitas(json: unknown): OpcaoDeCompra[] {
  const lido = respostaSchema.safeParse(json);
  if (!lido.success) throw new Error("SerpApi: resposta fora do formato");
  const opcoes = (lido.data.booking_options ?? []).flatMap(({ together: t }): OpcaoDeCompra[] => {
    const pedido = t?.booking_request;
    if (!t || !pedido || !pedido.url.startsWith(REDIRECIONADOR)) return [];
    // Uma opção com preço torto não derruba as outras.
    if (typeof t.price !== "number" || !Number.isFinite(t.price) || t.price <= 0) return [];
    const campos = [...new URLSearchParams(pedido.post_data)];
    if (!campos.length) return [];
    return [
      {
        vendedor: t.book_with?.trim() || SEM_NOME,
        companhia: t.airline === true,
        cents: toCents(t.price),
        url: pedido.url,
        campos,
      },
    ];
  });
  return opcoes.sort((a, b) => grupo(a) - grupo(b) || a.cents - b.cents);
}

/** A principal: a companhia; sem ela, a agência mais barata sem risco; por último, a com risco. */
export const lerOpcoesDeCompra = (json: unknown): OpcaoDeCompra | null =>
  opcoesAceitas(json)[0] ?? null;

/**
 * A agência mais barata, se custa pelo menos R$ 30 a menos que a principal. Se ela está em
 * recuperação judicial, vem junto a mais barata sem esse risco, com a mesma diferença.
 */
export function lerAgencias(json: unknown): OpcaoDeCompra[] {
  const [principal, ...resto] = opcoesAceitas(json);
  if (!principal) return [];
  const baratas = resto
    .filter((o) => !o.companhia && o.vendedor !== SEM_NOME)
    .filter((o) => principal.cents - o.cents >= ECONOMIA_MINIMA)
    .sort((a, b) => a.cents - b.cents);
  const [primeira] = baratas;
  if (!primeira) return [];
  const segura = baratas.find((o) => !emRecuperacaoJudicial(o.vendedor));
  return segura && segura !== primeira ? [primeira, segura] : [primeira];
}

/** Quantas opções a resposta trouxe, sirvam ou não. */
export const contarOpcoes = (json: unknown) =>
  respostaSchema.safeParse(json).data?.booking_options?.length ?? 0;

/**
 * Gasta uma busca da SerpApi. `opcao` null: o Google não mostrou onde comprar este voo, ou
 * nenhuma das `recebidas` veio num formato que o app aceita.
 */
export async function buscarCompra(
  v: VooExato,
  key: string,
  f: FetchLike = fetch,
): Promise<{
  opcao: OpcaoDeCompra | null;
  agencias: OpcaoDeCompra[];
  todas: OpcaoDeCompra[];
  recebidas: number;
}> {
  const res = await f(urlDaCompra(v, key), { signal: AbortSignal.timeout(30_000) });
  if (res.status === 401 || res.status === 403) throw new ProviderAuthError("Chave inválida");
  if (!res.ok) throw new Error(`SerpApi respondeu ${res.status}`);
  const json: unknown = await res.json();
  return {
    opcao: lerOpcoesDeCompra(json),
    agencias: lerAgencias(json),
    todas: opcoesAceitas(json),
    recebidas: contarOpcoes(json),
  };
}
