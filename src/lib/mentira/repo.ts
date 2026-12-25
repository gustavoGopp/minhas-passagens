import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Rotina } from "@/lib/semanas/semanas";
import { exigir } from "@/lib/supabase/exigir";
import { placarDaMentira, type CompraDeMentira, type VooComprado } from "./placar";

const compraSchema = z.object({
  de: z.string(),
  para: z.string(),
  dia: z.string(),
  price_cents: z.coerce.number(),
  decidido_em: z.string(),
});

/** Tudo o que o app já "comprou" de mentira para a pessoa. */
export async function lerComprasDeMentira(
  client: SupabaseClient,
  userId: string,
): Promise<CompraDeMentira[]> {
  const lidas = await client
    .from("compras_de_mentira")
    .select("de, para, dia, price_cents, decidido_em")
    .eq("user_id", userId)
    .order("dia")
    .limit(1000);
  exigir(lidas, "Falha ao ler a compra de mentira");
  return z.array(compraSchema).parse(lidas.data ?? []);
}

/** Quando o app conferiu o primeiro preço para a pessoa: é o começo das 4 semanas. */
export async function inicioDoTeste(client: SupabaseClient, userId: string) {
  const primeira = await client
    .from("buscas_de_compra")
    .select("feita_em")
    .eq("user_id", userId)
    .eq("motivo", "conferir")
    .order("feita_em")
    .limit(1);
  exigir(primeira, "Falha ao ler o começo da compra de mentira");
  return (
    z.array(z.object({ feita_em: z.string() })).parse(primeira.data ?? [])[0]?.feita_em ?? null
  );
}

const vooSchema = z.object({
  id: z.string(),
  booking_id: z.string(),
  airline: z.string(),
  origin: z.string(),
  destination: z.string(),
  departs_at: z.string(),
  arrives_at: z.string().nullable(),
  bookings: z.object({
    channel: z.string(),
    currency: z.string(),
    amount_cents: z.coerce.number().nullable(),
  }),
});

/** Os voos ativos da pessoa desde `desde`, com o valor de cada trecho em reais. */
async function voosComprados(
  client: SupabaseClient,
  userId: string,
  desde: string,
): Promise<VooComprado[]> {
  const lidos = await client
    .from("flights")
    .select(
      "id, booking_id, airline, origin, destination, departs_at, arrives_at, bookings!inner(channel, currency, amount_cents, status)",
    )
    .eq("user_id", userId)
    .eq("bookings.status", "active")
    // A que ela não vai usar não é a compra da semana.
    .is("sem_uso", null)
    .gte("departs_at", desde)
    .order("departs_at")
    .limit(1000);
  exigir(lidos, "Falha ao ler as passagens compradas");
  const voos = z.array(vooSchema).parse(lidos.data ?? []);
  if (!voos.length) return [];
  // O valor da reserva é dividido por todos os trechos dela, também os que já voaram.
  const daReserva = await client
    .from("flights")
    .select("booking_id")
    .eq("user_id", userId)
    .in("booking_id", [...new Set(voos.map((v) => v.booking_id))])
    .limit(1000);
  exigir(daReserva, "Falha ao contar os trechos das passagens");
  const trechos = new Map<string, number>();
  for (const { booking_id } of daReserva.data ?? [])
    trechos.set(String(booking_id), (trechos.get(String(booking_id)) ?? 0) + 1);
  return voos.map(({ bookings: b, ...v }) => ({
    ...v,
    valorCents:
      b.amount_cents === null || b.currency.trim() !== "BRL" || b.channel === "miles"
        ? null
        : Math.round(b.amount_cents / (trechos.get(v.booking_id) ?? 1)),
  }));
}

/** O placar para o resumo deste domingo; null se não há o que mostrar. */
export async function placarDoDomingo(
  client: SupabaseClient,
  userId: string,
  p: { rotina: Rotina | null; domingo: string; timeZone: string },
): Promise<string[] | null> {
  const { rotina } = p;
  const inicio = await inicioDoTeste(client, userId);
  if (!inicio || !rotina) return null;
  const [compras, voos] = await Promise.all([
    lerComprasDeMentira(client, userId),
    voosComprados(client, userId, inicio),
  ]);
  return placarDaMentira({ ...p, inicio, rotina, compras, voos });
}
