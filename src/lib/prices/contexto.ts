import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { addDays } from "@/lib/holidays/dates";
import { exigir } from "@/lib/supabase/exigir";
import {
  ultimosAvisos,
  type AvisoDeOutroMonitor,
  type AvisoGravado,
  type HistoryPoint,
} from "./alerts";
import type { Contexto } from "./check";
import type { MonitorRow } from "./repo";
import type { HolidayEvent } from "@/lib/holidays/types";
import { diasDeFeriado, diasSemCobranca } from "@/lib/semanas/na-busca";
import type { Rotina } from "@/lib/semanas/semanas";
import { rotinaDaPessoa } from "@/lib/semanas/repo";
import { lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { semUsoSchema } from "@/lib/trips/sem-uso";
import { voosNoTrecho } from "./resolvidas";

/** Linha de price_alerts no formato de `ultimosAvisos`. */
function avisoGravado(a: Record<string, unknown>): AvisoGravado {
  return {
    flight_date: a.flight_date as string,
    price_cents: Number(a.price_cents),
    signals: (a.signals as string[] | null) ?? [],
    created_at: a.created_at as string,
    sent_at: (a.sent_at as string | null) ?? null,
    channels: (a.channels as string[] | null) ?? [],
    last_error: (a.last_error as string | null) ?? null,
  };
}

/**
 * Avisos dos outros monitores da pessoa na mesma rota, desde que este monitor existe:
 * monitor recém-criado avisa mesmo que outro já tenha avisado antes dele.
 */
async function avisosDosOutros(
  client: SupabaseClient,
  m: MonitorRow,
  today: string,
): Promise<AvisoDeOutroMonitor[]> {
  const daRota = client
    .from("price_alerts")
    .select(
      "flight_date, departs_local, airline, price_cents, signals, created_at, sent_at, channels, last_error, price_monitors!inner(origin, destination)",
    )
    .eq("user_id", m.user_id)
    .neq("monitor_id", m.id)
    .eq("price_monitors.origin", m.origin)
    .eq("price_monitors.destination", m.destination)
    .gte("flight_date", today)
    .gte("created_at", m.created_at);
  // O mesmo voo para outra pessoa é outro aviso (aba Pessoas, exemplo 8).
  const { data, error } = await (
    m.para === null
      ? daRota.is("price_monitors.para", null)
      : daRota.eq("price_monitors.para", m.para)
  )
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`Falha ao ler os avisos da rota: ${error.message}`);
  return (data ?? []).map((a) => ({
    ...avisoGravado(a),
    departs_local: String(a.departs_local),
    airline: String(a.airline),
  }));
}

const trechosSchema = z.array(
  z.object({
    airline: z.string(),
    origin: z.string(),
    destination: z.string(),
    departs_at: z.string(),
    arrives_at: z.string().nullable(),
    sem_uso: semUsoSchema.nullable(),
    bookings: z.object({ status: z.string() }),
  }),
);

/**
 * O que a pessoa já resolveu no trecho do monitor: os voos que tem (volta uma semana: a
 * ida de ontem ainda resolve a de hoje) e os dias que não cobra (semana da rotina comprada
 * ou "Não viajo"). No semanal, também os dias a mais que um feriado abre.
 */
async function resolvidoNoTrecho(
  client: SupabaseClient,
  m: MonitorRow,
  today: string,
  holidays: HolidayEvent[],
) {
  // O que quem usa o app comprou ou não viaja não cala a busca de outra pessoa (exemplo 7).
  if (m.para !== null) return {};
  const [voos, rotina, marcas] = await Promise.all([
    client
      .from("flights")
      .select(
        "airline, origin, destination, departs_at, arrives_at, sem_uso, bookings!inner(status)",
      )
      .eq("user_id", m.user_id)
      .eq("bookings.status", "active")
      .gte("departs_at", `${addDays(today, -7)}T00:00:00Z`)
      .order("departs_at")
      .limit(1000),
    rotinaDaPessoa(client, m.user_id),
    lerMarcas(client, m.user_id),
  ]);
  if (voos.error) throw new Error(`Falha ao ler os voos do trecho: ${voos.error.message}`);
  const trechos = trechosSchema
    .parse(voos.data ?? [])
    .map((t) => ({ ...t, status: t.bookings.status }));
  const base = { rotina, rota: m, trechos, marcas };
  return {
    rotina,
    voosNoTrecho: voosNoTrecho(trechos, m),
    semViagem: diasSemCobranca(base),
    diasDeFeriado:
      m.rule.kind === "weekly"
        ? diasDeFeriado({ ...base, holidays, today, semanas: m.horizon_weeks })
        : [],
  };
}

/** O que o monitor já viu (90 dias) e já avisou, para avaliar ofertas novas. */
export async function contextoDoMonitor(
  client: SupabaseClient,
  m: MonitorRow,
  now: string,
  today: string,
  holidays: HolidayEvent[],
): Promise<
  Pick<
    Contexto,
    "history" | "lastAlerted" | "outros" | "voosNoTrecho" | "semViagem" | "diasDeFeriado"
  > & { rotina?: Rotina | null }
> {
  const since = new Date(Date.parse(now) - 90 * 86_400_000).toISOString();
  const [hist, alerted, outros, resolvido] = await Promise.all([
    client
      .from("price_observations")
      .select("flight_date, price_cents, observed_at, near_holiday")
      .eq("monitor_id", m.id)
      .gte("observed_at", since)
      .order("observed_at", { ascending: false })
      .limit(5000),
    client
      .from("price_alerts")
      .select("flight_date, price_cents, signals, created_at, sent_at, channels, last_error")
      .eq("monitor_id", m.id)
      .gte("flight_date", today)
      .order("created_at", { ascending: false }),
    avisosDosOutros(client, m, today),
    resolvidoNoTrecho(client, m, today, holidays),
  ]);
  const history: HistoryPoint[] = (hist.data ?? []).map((h) => ({
    flight_date: h.flight_date as string,
    price_cents: Number(h.price_cents),
    observed_at: h.observed_at as string,
    near_holiday: Boolean(h.near_holiday),
  }));
  // Sem saber o que já foi visto e avisado, não avalia: repetiria avisos.
  exigir(hist, "Falha ao ler os preços vistos");
  exigir(alerted, "Falha ao ler os avisos de preço");
  return {
    history,
    lastAlerted: ultimosAvisos((alerted.data ?? []).map(avisoGravado)),
    outros,
    ...resolvido,
  };
}
