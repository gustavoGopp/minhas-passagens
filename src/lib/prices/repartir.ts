import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { exigir } from "@/lib/supabase/exigir";
import type { HolidayEvent } from "@/lib/holidays";
import { utcToLocal } from "@/lib/trips/time";
import type { PriceAlertItem } from "./alerts";
import { alvosBuscaveis } from "./calendario-piloto";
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
  monitor: Pick<MonitorRow, "id" | "user_id" | "origin" | "destination">,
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
          // A rota de agora: a pessoa pode trocar a do monitor depois.
          origin: monitor.origin,
          destination: monitor.destination,
          observed_at: now,
        })),
      ),
      "Falha ao gravar os preços vistos",
    );
  if (r.alerts.length) {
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
    await trocarAvisoFraco(client, monitor, r.alerts);
  }
}

/**
 * O voo está no alvo deste monitor, e outro da mesma rota tem na fila um aviso mais fraco do
 * mesmo voo ("menor já visto", por exemplo): sai só o do alvo (tabela 2, linha 3). Aviso que
 * já saiu ou está saindo fica como está.
 */
async function trocarAvisoFraco(
  client: SupabaseClient,
  monitor: Pick<MonitorRow, "id" | "user_id" | "origin" | "destination">,
  alerts: PriceAlertItem[],
): Promise<void> {
  const noAlvo = alerts.filter((a) => a.signals.includes("at_target"));
  if (!noAlvo.length) return;
  const irmaos = await client
    .from("price_monitors")
    .select("id")
    .eq("user_id", monitor.user_id)
    .eq("origin", monitor.origin)
    .eq("destination", monitor.destination)
    .neq("id", monitor.id);
  const ids = (exigir(irmaos, "Falha ao ler os monitores da rota") ?? []).map((m) => m.id);
  if (!ids.length) return;
  for (const a of noAlvo)
    exigir(
      await client
        .from("price_alerts")
        .delete()
        .eq("user_id", monitor.user_id)
        .in("monitor_id", ids)
        .eq("departs_local", `${a.date}T${a.offer.time}`)
        .eq("airline", a.offer.airline)
        .is("sent_at", null)
        .is("last_attempt_at", null)
        .not("signals", "cs", "{at_target}"),
      "Falha ao trocar o aviso mais fraco",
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
    // Um monitor com problema não tira a busca dos outros.
    for (const linha of irmaos.data ?? [])
      await levarPara(linha).catch((e) => registrarFalha("precos:repartir-busca", e));

    async function levarPara(linha: unknown) {
      const m = lerLinhaDoMonitor(linha);
      const alvos = alvosBuscaveis(m, ctx).filter((t) => respondidas.has(t.date));
      if (!alvos.length) return;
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
  linhas: { id: string; date: string }[];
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
    linhas: deHoje.map((o) => ({ id: o.id as string, date: o.flight_date as string })),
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

/**
 * As datas repartidas que entraram nesta checagem saem do histórico na cópia sem checagem.
 * Não lança: a checagem já está gravada, e uma cópia a mais só repete um preço visto.
 */
export async function apagarRepartidas(
  client: SupabaseClient,
  repartidas: Repartidas,
  google: CheckResult["google"],
): Promise<void> {
  const entraram = new Set((google ?? []).filter((g) => g.respondeu).map((g) => g.date));
  const ids = repartidas.linhas.filter((l) => entraram.has(l.date)).map((l) => l.id);
  if (!ids.length) return;
  const { error } = await client.from("price_observations").delete().in("id", ids);
  if (error) await registrarFalha("precos:repartir-busca", error);
}
