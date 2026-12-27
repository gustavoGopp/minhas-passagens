import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import { listDecryptedKeys } from "@/lib/integrations/repo";
import { sobraDoMes } from "@/lib/mentira/regras";
import { claimInterval } from "@/lib/notify/config";
import { buscasQueCabem, contarBusca } from "@/lib/prices/cota";
import { buscarCompra } from "@/lib/prices/providers/serpapi-compra";
import type { FetchLike } from "@/lib/prices/providers/types";
import { rotinaDaPessoa } from "@/lib/semanas/repo";
import { exigir } from "@/lib/supabase/exigir";
import { utcToLocal } from "@/lib/trips/time";
import { compararVendas, escolherVoo } from "./comparar";

const FUSO = "America/Sao_Paulo";
/** Depois das checagens das 7h, para comparar um preço de hoje. */
const DEPOIS_DAS = "08:00";
const INTERVALO_MIN = 22 * 60;
/** Duas semanas, uma por dia. */
const COMPARACOES = 14;
/** Mesmo com dias perdidos, a medição acaba: ela gasta uma busca por dia. */
const ULTIMO_DIA = "2027-01-31";
const PRECO_DE_HOJE_MS = 24 * 3_600_000;
/** Com o saldo (4 s), cabe na folga que `prazo` deixa. */
const ESPERA_DA_BUSCA_MS = 15_000;

const aeroporto = z.string().transform((s) => s.trim());
const feitaSchema = z.object({
  origin: aeroporto,
  destination: aeroporto,
  flight_date: z.string(),
});
const vistoSchema = feitaSchema.extend({
  airline: z.string(),
  flight_number: z.string(),
  price_cents: z.coerce.number(),
});

/** As datas já comparadas, da mais nova para a mais antiga. */
async function comparacoesFeitas(admin: SupabaseClient, userId: string) {
  const lidas = await admin
    .from("google_do_dia")
    .select("origin, destination, flight_date")
    .eq("user_id", userId)
    .not("vendas", "is", null)
    .order("visto_em", { ascending: false })
    .limit(COMPARACOES);
  return z
    .array(feitaSchema)
    .parse(exigir(lidas, "Falha ao ler as comparações de venda") ?? [])
    .map(({ flight_date, ...v }) => ({ ...v, date: flight_date }));
}

/** Os voos diretos da rotina que o Google mostrou nas últimas 24 horas. */
async function voosDeHoje(admin: SupabaseClient, userId: string, now: string, hoje: string) {
  const rotina = await rotinaDaPessoa(admin, userId);
  const ids = [rotina?.ida, rotina?.volta].flatMap((s) => s?.monitores.map((m) => m.id) ?? []);
  if (!ids.length) return [];
  const lidos = await admin
    .from("price_observations")
    .select("origin, destination, flight_date, airline, flight_number, price_cents")
    .eq("user_id", userId)
    .in("monitor_id", ids)
    .eq("provider", "serpapi")
    .eq("transfers", 0)
    .not("flight_number", "is", null)
    .not("origin", "is", null)
    .not("destination", "is", null)
    .gt("flight_date", hoje)
    .gte("observed_at", new Date(Date.parse(now) - PRECO_DE_HOJE_MS).toISOString())
    .order("price_cents")
    .limit(200);
  return z
    .array(vistoSchema)
    .parse(exigir(lidos, "Falha ao ler os voos para comparar") ?? [])
    .map((v) => ({
      origin: v.origin,
      destination: v.destination,
      date: v.flight_date,
      airline: v.airline,
      flightNumber: v.flight_number,
      cents: v.price_cents,
    }));
}

async function compararDaPessoa(
  admin: SupabaseClient,
  userId: string,
  key: string,
  now: string,
  f: FetchLike,
): Promise<void> {
  const hoje = utcToLocal(now, FUSO).slice(0, 10);
  const feitas = await comparacoesFeitas(admin, userId);
  if (feitas.length >= COMPARACOES) return;
  const voo = escolherVoo(await voosDeHoje(admin, userId, now, hoje), feitas);
  if (!voo) return;
  const cota = await buscasQueCabem(admin, userId, key, now, f);
  if (!cota.ok) throw new Error(`sem comparar vendas: ${cota.motivo}`);
  // O calendário de preços vem antes: a medição só usa o que sobra do mês.
  if (sobraDoMes(cota.cabem, now) < 1) return;
  const { origin, destination, date } = voo;
  await contarBusca(admin, userId, { motivo: "abrir", origin, destination, date }, now);
  const { todas } = await buscarCompra(voo, key, (url, init) =>
    f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DA_BUSCA_MS) }),
  );
  exigir(
    // Só a coluna da comparação muda: os preços que a checagem guardou ficam.
    await admin.from("google_do_dia").upsert(
      {
        user_id: userId,
        origin,
        destination,
        flight_date: date,
        visto_em: hoje,
        vendas: compararVendas(todas, voo.numero),
      },
      { onConflict: "user_id,origin,destination,flight_date,visto_em" },
    ),
    "Falha ao guardar a comparação de venda",
  );
}

/**
 * Uma vez por dia, por duas semanas: quem vende o voo mais barato da rotina, e por quanto. Como
 * a compra de mentira, roda num ciclo sem checagem de preço e só com folga até `prazo` (epoch
 * ms). Falha de uma pessoa não para as outras.
 */
export async function compararVendasDoDia(
  admin: SupabaseClient,
  now: string,
  { ocupado, prazo }: { ocupado: boolean; prazo: number },
  f: FetchLike = fetch,
  relogio: () => number = Date.now,
): Promise<void> {
  const semTempo = () => relogio() > prazo;
  const local = utcToLocal(now, FUSO);
  if (ocupado || semTempo() || local.slice(11, 16) < DEPOIS_DAS) return;
  if (local.slice(0, 10) > ULTIMO_DIA) return;
  if (!(await claimInterval("vendas_last_run", now, INTERVALO_MIN)).claimed) return;
  for (const [userId, key] of await listDecryptedKeys(admin, "serpapi")) {
    if (semTempo()) break;
    try {
      await compararDaPessoa(admin, userId, key, now, f);
    } catch (e) {
      await registrarFalha("vendas:comparar", e);
    }
  }
}
