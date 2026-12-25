import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { exigir } from "@/lib/supabase/exigir";
import { monthStart, serpapiAllowance } from "./hybrid";
import { consultarSaldo } from "./providers/serpapi";
import type { FetchLike } from "./providers/types";

const ESPERA_DO_SALDO_MS = 4_000;

export interface BuscaDeCompra {
  motivo: "conferir" | "abrir";
  origin: string;
  destination: string;
  date: string;
}

/** Buscas no Google fora do calendário (conferir um preço, abrir a compra) neste mês. */
export async function buscasDeCompraNoMes(
  client: SupabaseClient,
  userId: string,
  now: string,
): Promise<number> {
  const lidas = await client
    .from("buscas_de_compra")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("feita_em", monthStart(now));
  exigir(lidas, "Falha ao contar as buscas de compra");
  return lidas.count ?? 0;
}

/** Conta a busca antes de ela sair: a que cair no meio também gastou. Só o servidor grava. */
export async function contarBusca(
  admin: SupabaseClient,
  userId: string,
  b: BuscaDeCompra,
  now: string,
): Promise<void> {
  exigir(
    await admin.from("buscas_de_compra").insert({
      user_id: userId,
      motivo: b.motivo,
      origin: b.origin,
      destination: b.destination,
      flight_date: b.date,
      feita_em: now,
    }),
    "Falha ao contar a busca",
  );
}

export type Cota =
  | { ok: true; cabem: number }
  /** Sem saber o saldo da conta, nada é buscado: o app nunca passa do plano grátis. */
  | { ok: false; motivo: "chave-recusada" | "saldo-desconhecido" };

/** Quantas buscas no Google ainda cabem no mês, com todas as que o app faz. */
export async function buscasQueCabem(
  client: SupabaseClient,
  userId: string,
  key: string,
  now: string,
  f: FetchLike = fetch,
): Promise<Cota> {
  const desde = monthStart(now);
  const [calendario, antigas, deCompra, conta] = await Promise.all([
    client
      .from("price_calendar_pilot")
      .select("requests")
      .eq("user_id", userId)
      .gte("checked_at", desde),
    client
      .from("price_checks")
      .select("near_requests")
      .eq("user_id", userId)
      .eq("near_provider", "serpapi")
      .gte("checked_at", desde),
    buscasDeCompraNoMes(client, userId, now),
    consultarSaldo(key, (url, init) =>
      f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DO_SALDO_MS) }),
    ),
  ]);
  exigir(calendario, "Falha ao contar as buscas do calendário");
  exigir(antigas, "Falha ao contar as buscas das checagens");
  if (conta.saldo === null)
    return { ok: false, motivo: conta.chaveRecusada ? "chave-recusada" : "saldo-desconhecido" };
  const numero = z.number().nullish();
  const soma = (linhas: unknown[]) =>
    linhas.reduce<number>((n, v) => n + (numero.parse(v) ?? 0), 0);
  const cabem = serpapiAllowance({
    usedThisMonth:
      soma((calendario.data ?? []).map((l) => l.requests)) +
      soma((antigas.data ?? []).map((l) => l.near_requests)) +
      deCompra,
    searchesLeft: conta.saldo,
  });
  return { ok: true, cabem };
}
