import { z } from "zod";
import { toCents, type FetchLike } from "./types";

// Busca de calendário do Google Flights pela SerpApi (engine google_flights_calendar):
// uma busca devolve o menor preço de cada dia num intervalo de datas. Não devolve
// companhia, horário nem número do voo. Serve para escolher as datas que ganham busca
// por data (calendario-piloto.ts).
//
// A leitura é estrita: resposta que não bate com o formato esperado NÃO vira preço;
// volta como "formato", só com os nomes dos campos de primeiro nível.

export interface PedidoDeCalendario {
  origin: string;
  destination: string;
  /** Primeiro e último dia do intervalo, YYYY-MM-DD. */
  inicio: string;
  fim: string;
  directOnly: boolean;
  /** Filtro de horário de partida (`outbound_times`), ou null para qualquer horário. */
  horarios: string | null;
  /** Só estas companhias (IATA); vazio ou ausente, qualquer uma. */
  companhias?: string[];
}

export type LeituraDoCalendario =
  | {
      tipo: "ok";
      /** Datas com preço aceito, em centavos de real. */
      precos: { date: string; priceCents: number }[];
      /** Itens que vieram na resposta. */
      devolvidas: number;
      /** Itens recusados: preço ou data fora do formato, data repetida ou fora do pedido. */
      recusadas: number;
      /** Nomes dos campos que vieram (sem valores), para saber se há link do Google Flights. */
      campos: string[];
    }
  | { tipo: "formato"; campos: string[] }
  | {
      tipo: "erro";
      mensagem: string;
      /** A SerpApi respondeu e disse que não há resultado (não é falha de rede nem de chave). */
      semResultado: boolean;
    };

/** Espera curta: a busca roda antes da checagem normal e não pode segurá-la. */
const ESPERA_DA_BUSCA_MS = 10_000;

export function calendarioUrl(q: PedidoDeCalendario, key: string): string {
  const p = new URLSearchParams({
    engine: "google_flights_calendar",
    departure_id: q.origin,
    arrival_id: q.destination,
    date_range_start: q.inicio,
    date_range_end: q.fim,
    type: "2", // só ida
    currency: "BRL",
    hl: "pt",
    gl: "br",
    api_key: key,
  });
  if (q.directOnly) p.set("stops", "1");
  if (q.horarios) p.set("outbound_times", q.horarios);
  if (q.companhias?.length) p.set("include_airlines", q.companhias.join(","));
  return `https://serpapi.com/search.json?${p}`;
}

const erroSchema = z.looseObject({ error: z.string().min(1) });
const respostaSchema = z.looseObject({
  // A moeda pedida precisa voltar confirmada: sem isso o número não é um preço em reais.
  search_parameters: z.looseObject({ currency: z.literal("BRL") }),
  prices: z.array(z.unknown()),
});
const itemSchema = z.looseObject({
  outbound_date: z.iso.date(),
  // Só ida: item com data de volta não é o que foi pedido.
  return_date: z.undefined().optional(),
  price: z.number().positive().finite(),
});

const ehObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Nomes dos campos de primeiro nível e, dentro de `search_metadata`, os que terminam em
 * `_url` (é onde a busca por data traz o link do Google Flights). Só nomes, nunca valores.
 */
function camposDaResposta(json: unknown): string[] {
  if (!ehObjeto(json)) return [];
  const meta = ehObjeto(json.search_metadata) ? Object.keys(json.search_metadata) : [];
  return [
    ...Object.keys(json),
    ...meta.filter((k) => k.endsWith("_url")).map((k) => `search_metadata.${k}`),
  ].sort();
}

/** Lê a resposta do calendário. Não lança: o que não é preço certo volta como recusa. */
export function lerCalendario(json: unknown, q: PedidoDeCalendario): LeituraDoCalendario {
  const campos = camposDaResposta(json);
  const erro = erroSchema.safeParse(json);
  if (erro.success) return { tipo: "erro", mensagem: erro.data.error, semResultado: true };
  const lido = respostaSchema.safeParse(json);
  if (!lido.success) return { tipo: "formato", campos };

  const porData = new Map<string, number | null>();
  let recusadas = 0;
  for (const bruto of lido.data.prices) {
    const item = itemSchema.safeParse(bruto);
    if (!item.success || item.data.outbound_date < q.inicio || item.data.outbound_date > q.fim) {
      recusadas++;
      continue;
    }
    const data = item.data.outbound_date;
    if (porData.has(data)) {
      // A mesma data duas vezes: não dá para saber qual vale. As duas saem.
      recusadas += porData.get(data) === null ? 1 : 2;
      porData.set(data, null);
      continue;
    }
    porData.set(data, toCents(item.data.price));
  }
  const precos = [...porData]
    .flatMap(([date, priceCents]) => (priceCents === null ? [] : [{ date, priceCents }]))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { tipo: "ok", precos, devolvidas: lido.data.prices.length, recusadas, campos };
}

/** Faz a busca. Não lança: falha de rede, de chave ou de formato volta no resultado. */
export async function buscarCalendario(
  q: PedidoDeCalendario,
  key: string,
  f: FetchLike = fetch,
): Promise<LeituraDoCalendario> {
  let res: Response;
  try {
    res = await f(calendarioUrl(q, key), { signal: AbortSignal.timeout(ESPERA_DA_BUSCA_MS) });
  } catch {
    return { tipo: "erro", mensagem: "sem resposta", semResultado: false };
  }
  if (res.status === 401 || res.status === 403)
    return { tipo: "erro", mensagem: "chave recusada", semResultado: false };
  const corpo: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const erro = erroSchema.safeParse(corpo);
    return {
      tipo: "erro",
      mensagem: erro.success ? erro.data.error : `SerpApi respondeu ${res.status}`,
      // Recusa com texto da própria SerpApi (4xx) é resposta dela; limite (429) e pane (5xx), não.
      semResultado: erro.success && res.status < 500 && res.status !== 429,
    };
  }
  return lerCalendario(corpo, q);
}
