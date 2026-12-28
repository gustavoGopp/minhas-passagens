import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { exigir } from "@/lib/supabase/exigir";
import type { HolidayEvent } from "@/lib/holidays";
import { addDays } from "@/lib/holidays/dates";
import { utcToLocal } from "@/lib/trips/time";
import type { PriceAlertItem } from "./alerts";
import { TABELA_DO_GOOGLE } from "./calendario";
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
  monitor: Pick<MonitorRow, "id" | "user_id" | "origin" | "destination" | "para">,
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
          observed_at: o.observed_at ?? now,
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
 * mesmo voo ("perto do alvo", por exemplo): sai só o do alvo (tabela 2, linha 3). Aviso que
 * já saiu ou está saindo fica como está.
 */
async function trocarAvisoFraco(
  client: SupabaseClient,
  monitor: Pick<MonitorRow, "id" | "user_id" | "origin" | "destination" | "para">,
  alerts: PriceAlertItem[],
): Promise<void> {
  const noAlvo = alerts.filter((a) => a.signals.includes("at_target"));
  if (!noAlvo.length) return;
  const daRota = client
    .from("price_monitors")
    .select("id")
    .eq("user_id", monitor.user_id)
    .eq("origin", monitor.origin)
    .eq("destination", monitor.destination)
    .neq("id", monitor.id);
  const irmaos = await (monitor.para === null
    ? daRota.is("para", null)
    : daRota.eq("para", monitor.para));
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
      .is("para", null)
      .neq("id", quemBuscou.id);
    exigir(irmaos, "Falha ao ler os monitores da rota");
    // Um monitor com problema não tira a busca dos outros.
    for (const linha of irmaos.data ?? [])
      await levarPara(linha).catch((e) => registrarFalha("precos:repartir-busca", e));

    async function levarPara(linha: unknown) {
      const m = lerLinhaDoMonitor(linha);
      const alvos = alvosBuscaveis(m, ctx).filter((t) => respondidas.has(t.date));
      if (!alvos.length) return;
      const conhecido = await contextoDoMonitor(client, m, ctx.now, ctx.today, ctx.holidays);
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
  /** Cópias sem checagem, que saem quando entram em uma. */
  linhas: { id: string; date: string }[];
  ofertas: Offer[];
  /** Datas que o Google já respondeu hoje a este monitor, mesmo sem voo que sirva. */
  datas: string[];
}

/**
 * O que o Google já respondeu hoje para este monitor: preços que outro monitor buscou e os
 * das checagens dele mais cedo. Sem isso, a segunda checagem do dia voltaria ao preço da
 * fonte grátis, que o Google acabou de desmentir.
 */
export async function ofertasRepartidas(
  client: SupabaseClient,
  monitor: MonitorRow,
  today: string,
  timeZone: string,
): Promise<Repartidas> {
  const vistos = client
    .from("price_observations")
    .select(
      "id, check_id, flight_date, departs_local, airline, flight_number, price_cents, currency, transfers, duration_min, found_at, observed_at, booking_url",
    )
    .eq("monitor_id", monitor.id)
    .eq("user_id", monitor.user_id)
    .eq("provider", "serpapi")
    // A rota de agora: a pessoa pode ter trocado a do monitor hoje.
    .eq("origin", monitor.origin)
    .eq("destination", monitor.destination)
    .gte("flight_date", today)
    // Um dia de folga: o dia é o do fuso da pessoa, conferido abaixo.
    .gte("observed_at", `${addDays(today, -1)}T00:00:00Z`);
  const respondidas = client
    .from(TABELA_DO_GOOGLE)
    .select("range_start, range_end")
    .eq("monitor_id", monitor.id)
    .eq("user_id", monitor.user_id)
    .eq("round_date", today)
    .eq("dates_returned", 1)
    .is("error", null);
  const [precos, buscas] = await Promise.all([vistos, respondidas]);
  const deHoje = (exigir(precos, "Falha ao ler os preços do Google de hoje") ?? []).filter(
    (o) => utcToLocal(o.observed_at as string, timeZone).slice(0, 10) === today,
  );
  // Cada checagem grava de novo o preço que reaproveitou: vale só a cópia mais nova.
  const ultima = new Map<string, number>();
  for (const o of deHoje) {
    const quando = Date.parse(o.observed_at as string);
    ultima.set(o.flight_date, Math.max(quando, ultima.get(o.flight_date) ?? 0));
  }
  const valem = new Map(
    deHoje
      .filter((o) => Date.parse(o.observed_at as string) === ultima.get(o.flight_date))
      // A cópia guarda a hora da busca: o mesmo voo pode estar gravado mais de uma vez.
      .map((o) => [`${o.departs_local}|${o.airline}|${o.flight_number}|${o.price_cents}`, o]),
  );
  // Falha do Google nunca derruba a checagem normal.
  if (buscas.error) await registrarFalha("precos:repartir-busca", buscas.error);
  const porData = (buscas.data ?? []).filter((b) => b.range_start === b.range_end);
  return {
    linhas: deHoje
      .filter((o) => o.check_id === null)
      .map((o) => ({ id: o.id as string, date: o.flight_date as string })),
    datas: [...new Set([...ultima.keys(), ...porData.map((b) => b.range_start as string)])],
    ofertas: [...valem.values()].map((o) => ({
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
      vistoEm: o.observed_at as string,
    })),
  };
}

/**
 * Junta às buscas desta checagem as datas que o Google já respondeu hoje. Elas passam pelo
 * mesmo caminho do Google, sem gastar busca.
 */
export function comRepartidas(
  google: BuscasDoGoogle,
  repartidas: Pick<Repartidas, "ofertas" | "datas">,
  alvos: Target[],
): BuscasDoGoogle {
  const datas = new Set(repartidas.datas);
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
        const offers = repartidas.ofertas.filter((o) => q.dates.includes(o.date));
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
