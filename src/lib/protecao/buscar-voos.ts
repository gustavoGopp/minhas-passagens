/**
 * Pergunta ao Google Flights os próximos voos à venda de quem perdeu o seu (linhas 12 e 13
 * da tabela aprovada em 24/12/2026). Cada dia consultado gasta uma busca do plano grátis:
 * no máximo duas por toque, e nenhuma quando a SerpApi diz que o saldo acabou.
 */
import { airportTimeZone } from "@/lib/airports";
import { addDays } from "@/lib/holidays/dates";
import { serpapiAllowance } from "@/lib/prices/hybrid";
import { consultarSaldo, serpapi } from "@/lib/prices/providers/serpapi";
import { ProviderAuthError, type FetchLike } from "@/lib/prices/providers/types";
import type { Offer } from "@/lib/prices/types";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { escolherVoos } from "./proximos-voos";

export type ProximosVoos = { ok: true; voos: Offer[] } | { ok: false; erro: string };

const CHAVE_RECUSADA = "A SerpApi recusou a chave. Confira em Integrações.";
const SEM_BUSCAS = "As buscas grátis do mês acabaram. Veja os voos no site da companhia.";
const NAO_DEU = "Não consegui consultar os voos agora. Tente de novo ou veja no site da companhia.";

export async function buscarProximosVoos(
  key: string,
  perdido: Pick<FlightRow, "airline" | "origin" | "destination" | "departs_at">,
  now: string,
  f: FetchLike = fetch,
): Promise<ProximosVoos> {
  const conta = await consultarSaldo(key, f);
  if (conta.chaveRecusada) return { ok: false, erro: CHAVE_RECUSADA };
  const cabem = serpapiAllowance({ usedThisMonth: 0, searchesLeft: conta.saldo });
  if (cabem < 1) return { ok: false, erro: SEM_BUSCAS };

  const tz = airportTimeZone(perdido.origin) ?? DEFAULT_TZ;
  const [hoje, dia] = [now, perdido.departs_at].map((i) => utcToLocal(i, tz).slice(0, 10));
  const primeiro = dia > hoje ? dia : hoje;
  try {
    for (const [i, date] of [primeiro, addDays(primeiro, 1)].entries()) {
      if (i >= cabem)
        return { ok: false, erro: "Nenhum voo no primeiro dia, e acabaram as buscas grátis." };
      const r = await serpapi().search(
        {
          origin: perdido.origin,
          destination: perdido.destination,
          dates: [date],
          directOnly: true,
          originTimeZone: tz,
        },
        key,
        f,
      );
      if (r.failedDates.length) return { ok: false, erro: NAO_DEU };
      const voos = escolherVoos(r.offers, perdido, now);
      if (voos.length) return { ok: true, voos };
    }
    return { ok: true, voos: [] };
  } catch (e) {
    if (e instanceof ProviderAuthError) return { ok: false, erro: CHAVE_RECUSADA };
    throw e;
  }
}
