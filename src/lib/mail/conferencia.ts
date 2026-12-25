/**
 * Conferência da noite: uma vez por dia, de madrugada, a lista de e-mails dos últimos 7 dias
 * é relida inteira e comparada com o que o app já viu. A leitura de sempre só pergunta "o que
 * chegou de novo?" e, em 24/12, uma fila parada ficou dois dias sem ninguém saber.
 */
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { listMessageIds, recentQueries } from "./gmail";

const HORA_DA_CONFERENCIA = "03:00";
const DIAS_CONFERIDOS = 7;
/** 500 e-mails por página. */
const PAGINAS = 5;

/** Já passou das 3h (Brasília) e a de hoje ainda não foi feita. */
export function conferenciaDevida(ultima: string | null, now: string): boolean {
  const agora = utcToLocal(now, DEFAULT_TZ);
  if (agora.slice(11, 16) < HORA_DA_CONFERENCIA) return false;
  return !ultima || utcToLocal(ultima, DEFAULT_TZ).slice(0, 10) < agora.slice(0, 10);
}

/** Os ids de todos os e-mails de viagem dos últimos `dias`. Passou do prazo: desiste. */
export async function idsRecentes(
  token: string,
  f: typeof fetch,
  dias = DIAS_CONFERIDOS,
  passouDoPrazo: () => boolean = () => false,
): Promise<string[]> {
  const ids = new Set<string>();
  for (const q of recentQueries(dias)) {
    let pagina: string | null = null;
    let lidas = 0;
    do {
      if (passouDoPrazo()) throw new Error("Sem tempo para reler a lista de e-mails nesta rodada.");
      const r = await listMessageIds(token, q, pagina, f);
      r.ids.forEach((id) => ids.add(id));
      pagina = r.nextPageToken;
    } while (pagina && ++lidas < PAGINAS);
  }
  return [...ids];
}
