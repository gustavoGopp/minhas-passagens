import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { googleParado, type EventoDoGoogle, type GoogleParado } from "./google-parado";
import { monthStart } from "./hybrid";

/** Teto de linhas por leitura: bem acima do que um mês de checagens grava. */
const LIMITE = 1000;

/**
 * Situação do Google Flights para uma pessoa, para a tela Preços. Sem chave da SerpApi não há
 * o que dizer.
 */
export async function situacaoDoGoogle(
  client: SupabaseClient,
  userId: string,
  now = new Date().toISOString(),
): Promise<GoogleParado> {
  const inicio = monthStart(now);
  const [chave, piloto, checagens] = await Promise.all([
    client
      .from("user_integrations")
      .select("updated_at")
      .eq("user_id", userId)
      .eq("provider", "serpapi")
      .maybeSingle(),
    client
      .from("price_calendar_pilot")
      .select("checked_at, requests, error")
      .eq("user_id", userId)
      .gte("checked_at", inicio)
      .order("checked_at", { ascending: false })
      .limit(LIMITE),
    client
      .from("price_checks")
      .select("checked_at, near_requests, near_skipped")
      .eq("user_id", userId)
      .gte("checked_at", inicio)
      .or("near_skipped.not.is.null,near_requests.gt.0")
      .order("checked_at", { ascending: false })
      .limit(LIMITE),
  ]);
  for (const r of [chave, piloto, checagens])
    if (r.error) throw new Error(`Falha ao ler a situação do Google: ${r.error.message}`);
  if (!chave.data) return null;
  const eventos: EventoDoGoogle[] = [
    ...(piloto.data ?? []).map((l) => ({
      em: String(l.checked_at),
      buscas: Number(l.requests),
      motivo: (l.error as string | null) ?? null,
    })),
    ...(checagens.data ?? []).map((c) => ({
      em: String(c.checked_at),
      buscas: Number(c.near_requests ?? 0),
      motivo: (c.near_skipped as string | null) ?? null,
    })),
  ];
  return googleParado({ eventos, now, chaveSalvaEm: String(chave.data.updated_at) });
}
