import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { exigir } from "@/lib/supabase/exigir";
import type { HolidayEvent } from "@/lib/holidays";
import { utcToLocal } from "@/lib/trips/time";
import type { PriceAlertItem } from "./alerts";
import { alvosDe } from "./calendario-piloto";
import {
  avaliarOfertas,
  type BuscasDoGoogle,
  type CheckResult,
  type ObservationRow,
} from "./check";
import { contextoDoMonitor } from "./contexto";
import { lerLinhaDoMonitor, MONITOR_COLS } from "./linha";
import type { MonitorRow } from "./repo";
import type { Offer, Target } from "./types";

// Uma busca do Google, todos os monitores que queriam aquela data (tabela 2, aprovada
// pelo dono em 23/12/2026, issue 129). Quem busca reparte na hora:
//   1. cada outro monitor da rota, com o mesmo filtro de conexão, avalia as ofertas com
//      as próprias janelas, companhias e alvo; se for caso de aviso, ele sai já;
//   2. o preço fica gravado para ele sem checagem (check_id nulo) e entra na próxima
//      checagem dele no mesmo dia, que é o que a tela do monitor mostra.

/** Grava preços vistos e avisos de um monitor. `checkId` nulo: preço vindo de repartição. */
export async function gravarPrecos(
  client: SupabaseClient,
  monitor: Pick<MonitorRow, "id" | "user_id">,
  r: { observations: ObservationRow[]; alerts: PriceAlertItem[] },
  checkId: string | null,
  now: string,
): Promise<void> {
  if (r.observations.length)
    exigir(
      await client.from("price_observations").insert(
        r.observations.map((o) => ({
          ...o,
          monitor_id: monitor.id,
          check_id: checkId,
          user_id: monitor.user_id,
          observed_at: now,
        })),
      ),
      "Falha ao gravar os preços vistos",
    );
  if (r.alerts.length)
    exigir(
      await client.from("price_alerts").insert(
        r.alerts.map((a) => ({
          monitor_id: monitor.id,
          user_id: monitor.user_id,
          flight_date: a.date,
          departs_local: `${a.date}T${a.offer.time}`,
          airline: a.offer.airline,
          flight_number: a.offer.flightNumber,
          price_cents: a.offer.priceCents,
          signals: a.signals,
          created_at: now,
          booking_url: a.offer.bookingUrl ?? null,
        })),
      ),
      "Falha ao gravar os avisos de preço",
    );
}

/**
 * Leva o resultado das buscas por data aos outros monitores que queriam as mesmas datas.
 * Nunca lança: a checagem de quem buscou já está gravada.
 */
export async function repartirBusca(
  client: SupabaseClient,
  quemBuscou: MonitorRow,
  buscadas: string[],
  result: Pick<CheckResult, "google" | "ofertasDoGoogle">,
  ctx: { now: string; today: string; holidays: HolidayEvent[] },
): Promise<void> {
  try {
    const respondidas = new Set(
      (result.google ?? [])
        .filter((g) => g.respondeu && buscadas.includes(g.date))
        .map((g) => g.date),
    );
    if (!respondidas.size) return;
    const irmaos = await client
      .from("price_monitors")
      .select(MONITOR_COLS)
      .eq("user_id", quemBuscou.user_id)
      .eq("provider", "travelpayouts")
      .eq("active", true)
      .eq("origin", quemBuscou.origin)
      .eq("destination", quemBuscou.destination)
      .eq("allow_connections", quemBuscou.allow_connections)
      .neq("id", quemBuscou.id);
    exigir(irmaos, "Falha ao ler os monitores da rota");
    for (const linha of irmaos.data ?? []) {
      const m = lerLinhaDoMonitor(linha);
      const alvos = alvosDe(m, ctx).filter((t) => respondidas.has(t.date));
      if (!alvos.length) continue;
      const conhecido = await contextoDoMonitor(client, m, ctx.now, ctx.today);
      const r = avaliarOfertas(
        m,
        alvos,
        result.ofertasDoGoogle,
        { ...conhecido, now: ctx.now, holidays: ctx.holidays },
        () => "serpapi",
      );
      await gravarPrecos(client, m, r, null, ctx.now);
    }
  } catch (e) {
    await registrarFalha("precos:repartir-busca", e);
  }
}

export interface Repartidas {
  ids: string[];
  ofertas: Offer[];
}

/** Os preços que outro monitor já buscou hoje para este e que ainda não entraram em checagem. */
export async function ofertasRepartidas(
  client: SupabaseClient,
  monitor: MonitorRow,
  today: string,
  timeZone: string,
): Promise<Repartidas> {
  const { data, error } = await client
    .from("price_observations")
    .select(
      "id, flight_date, departs_local, airline, flight_number, price_cents, currency, transfers, duration_min, found_at, observed_at, booking_url",
    )
    .eq("monitor_id", monitor.id)
    .eq("user_id", monitor.user_id)
    .eq("provider", "serpapi")
    .is("check_id", null)
    .gte("flight_date", today);
  if (error) throw new Error(`Falha ao ler os preços repartidos: ${error.message}`);
  const deHoje = (data ?? []).filter(
    (o) => utcToLocal(o.observed_at as string, timeZone).slice(0, 10) === today,
  );
  return {
    ids: deHoje.map((o) => o.id as string),
    ofertas: deHoje.map((o) => ({
      date: o.flight_date as string,
      time: String(o.departs_local).slice(11, 16),
      origin: monitor.origin,
      destination: monitor.destination,
      airline: o.airline as string,
      flightNumber: (o.flight_number as string | null) ?? null,
      priceCents: Number(o.price_cents),
      currency: o.currency as string,
      transfers: Number(o.transfers),
      durationMin: (o.duration_min as number | null) ?? null,
      foundAt: (o.found_at as string | null) ?? null,
      bookingUrl: (o.booking_url as string | null) ?? null,
    })),
  };
}

/**
 * Junta às buscas desta checagem as datas que outro monitor já buscou. Elas passam pelo
 * mesmo caminho do Google, sem gastar busca.
 */
export function comRepartidas(
  google: BuscasDoGoogle,
  repartidas: Offer[],
  alvos: Target[],
): BuscasDoGoogle {
  const datas = new Set(repartidas.map((o) => o.date));
  const novas = alvos.filter(
    (t) => datas.has(t.date) && !google.targets.some((g) => g.date === t.date),
  );
  if (!novas.length) return google;
  const prontas = new Set(novas.map((t) => t.date));
  return {
    ...google,
    targets: [...google.targets, ...novas],
    provider: {
      ...google.provider,
      async search(q, key, f) {
        if (!q.dates.every((d) => prontas.has(d))) return google.provider.search(q, key, f);
        const offers = repartidas.filter((o) => q.dates.includes(o.date));
        return { offers, requests: 0, failedDates: [], datesWithData: q.dates };
      },
    },
  };
}

/** Os preços repartidos entraram numa checagem: a cópia sem checagem sai do histórico. */
export async function apagarRepartidas(client: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  exigir(
    await client.from("price_observations").delete().in("id", ids),
    "Falha ao limpar os preços repartidos",
  );
}
