import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { airportTimeZone } from "@/lib/airports";
import { registrarFalha } from "@/lib/falhas";
import { utcToLocal } from "@/lib/trips/time";
import {
  CAL_TETO_POR_DIA,
  compararComOutraFonte,
  horariosDaJanela,
  intervalosDoCalendario,
  pedacosDaRodada,
  type Intervalo,
} from "./calendario";
import { monthStart, serpapiAllowance } from "./hybrid";
import { serpapiSearchesLeft } from "./providers/serpapi";
import { buscarCalendario, type LeituraDoCalendario } from "./providers/serpapi-calendario";
import type { FetchLike } from "./providers/types";
import { expandRule } from "./rule";
import type { MonitorConfig } from "./types";

// Piloto do calendário (só medição, aprovado pelo dono em 03/12): uma vez por dia e por
// monitor, pede à SerpApi o menor preço de cada dia entre hoje+60 e hoje+150 e guarda
// só contagens em price_calendar_pilot. Nada daqui vira preço visto, aviso ou tela.
// As buscas contam no teto mensal do app, junto com as buscas por data; na dúvida
// (saldo ou contagem desconhecidos), não busca.

const TABELA = "price_calendar_pilot";
/** Semanas que cobrem os 150 dias, para achar os dias de interesse do monitor. */
const SEMANAS_DO_INTERVALO = 22;
/** Preço do Travelpayouts serve para comparar se foi visto há no máximo 36 horas. */
const VALIDADE_DA_OUTRA_FONTE_MS = 36 * 3_600_000;

// O agendador tem 60 s por execução e o piloto roda antes da checagem normal. Por isso
// as esperas são curtas (a busca tem 10 s, em serpapi-calendario.ts) e o segundo
// pedaço só sai se o primeiro foi rápido; senão fica para a rodada de outro dia.
const ESPERA_DO_SALDO_MS = 3_000;
const PRAZO_DO_SEGUNDO_PEDACO_MS = 6_000;

const linhaSchema = z.object({
  round_date: z.string(),
  requests: z.number(),
  error: z.string().nullable(),
  range_start: z.string(),
  range_end: z.string(),
  first_date: z.string().nullable(),
  last_date: z.string().nullable(),
});
const requestsSchema = z.array(z.object({ requests: z.number() }));
const precosVistosSchema = z.array(z.object({ flight_date: z.string(), price_cents: z.number() }));

const soma = (linhas: { requests: number }[]) => linhas.reduce((n, l) => n + l.requests, 0);

/** Buscas de calendário da pessoa desde `desde` (para o teto mensal do app). */
async function buscasDesde(client: SupabaseClient, userId: string, desde: string) {
  const { data, error } = await client
    .from(TABELA)
    .select("requests")
    .eq("user_id", userId)
    .gte("checked_at", desde);
  if (error) throw new Error(`${TABELA}: ${error.message}`);
  return soma(requestsSchema.parse(data ?? []));
}

/** Menor preço do Travelpayouts por data, visto há pouco nas checagens do monitor. */
async function precosDaOutraFonte(
  client: SupabaseClient,
  monitor: MonitorConfig,
  total: Intervalo,
  now: string,
) {
  const { data, error } = await client
    .from("price_observations")
    .select("flight_date, price_cents")
    .eq("monitor_id", monitor.id)
    .eq("provider", "travelpayouts")
    .eq("currency", "BRL")
    .gte("observed_at", new Date(Date.parse(now) - VALIDADE_DA_OUTRA_FONTE_MS).toISOString())
    .gte("flight_date", total.inicio)
    .lte("flight_date", total.fim)
    .limit(5000);
  if (error) throw new Error(`price_observations: ${error.message}`);
  const menor = new Map<string, number>();
  for (const o of precosVistosSchema.parse(data ?? []))
    menor.set(o.flight_date, Math.min(menor.get(o.flight_date) ?? Infinity, o.price_cents));
  return menor;
}

/** O que a leitura de uma busca vira na linha do piloto. */
function resultadoDaBusca(
  lido: LeituraDoCalendario,
  interesse: string[],
  outra: Map<string, number>,
) {
  if (lido.tipo === "erro")
    return { interest_dates: interesse.length, error: lido.mensagem.slice(0, 200) };
  if (lido.tipo === "formato")
    return {
      interest_dates: interesse.length,
      error: "formato inesperado",
      fields: lido.campos.join(", ").slice(0, 300),
    };
  return {
    dates_returned: lido.devolvidas,
    dates_priced: lido.precos.length,
    dates_refused: lido.recusadas,
    first_date: lido.precos[0]?.date ?? null,
    last_date: lido.precos.at(-1)?.date ?? null,
    ...compararComOutraFonte(lido.precos, interesse, outra),
    error: null,
    fields: lido.campos.join(", ").slice(0, 300),
  };
}

async function rodada(
  client: SupabaseClient,
  monitor: MonitorConfig & { user_id: string },
  key: string,
  now: string,
  usadasPorDataNoMes: number,
  f: FetchLike,
  relogio: () => number,
): Promise<number> {
  const inicio = relogio();
  const saldoDe = () =>
    serpapiSearchesLeft(key, (url, init) =>
      f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DO_SALDO_MS) }),
    );
  const today = utcToLocal(now, airportTimeZone(monitor.origin) ?? "America/Sao_Paulo").slice(
    0,
    10,
  );
  const noMes = await buscasDesde(client, monitor.user_id, monthStart(now));
  const recentes = await client
    .from(TABELA)
    .select("round_date, requests, error, range_start, range_end, first_date, last_date")
    .eq("monitor_id", monitor.id)
    .order("round_date", { ascending: false })
    .limit(10);
  if (recentes.error) throw new Error(`${TABELA}: ${recentes.error.message}`);
  const linhas = z.array(linhaSchema).parse(recentes.data ?? []);
  // No máximo uma rodada por monitor por dia.
  if (linhas.some((l) => l.round_date === today)) return noMes;

  const ultima = linhas.find((l) => l.requests > 0)?.round_date;
  const pedacos = pedacosDaRodada(linhas.filter((l) => l.round_date === ultima));
  const intervalos = intervalosDoCalendario(today, pedacos);
  const total = { inicio: intervalos[0].inicio, fim: intervalos[intervalos.length - 1].fim };
  const base = {
    user_id: monitor.user_id,
    monitor_id: monitor.id,
    round_date: today,
    checked_at: now,
  };

  let saldo = await saldoDe();
  const hoje = await client
    .from(TABELA)
    .select("requests")
    .eq("user_id", monitor.user_id)
    .eq("round_date", today);
  if (hoje.error) throw new Error(`${TABELA}: ${hoje.error.message}`);
  const cabemNoMes = serpapiAllowance({
    usedThisMonth: usadasPorDataNoMes + noMes,
    searchesLeft: saldo,
  });
  const motivo =
    saldo === null
      ? "saldo desconhecido"
      : cabemNoMes < pedacos
        ? "cota do mês"
        : CAL_TETO_POR_DIA - soma(requestsSchema.parse(hoje.data ?? [])) < pedacos
          ? "teto do dia"
          : null;
  if (motivo) {
    // Rodada pulada: fica anotada (e vale como a rodada do dia), sem gastar busca.
    const pulo = await client.from(TABELA).insert({
      ...base,
      range_start: total.inicio,
      range_end: total.fim,
      requests: 0,
      searches_left_before: saldo,
      error: motivo,
    });
    // 23505: outra checagem do mesmo monitor já anotou a rodada de hoje.
    if (pulo.error && pulo.error.code !== "23505")
      throw new Error(`${TABELA}: ${pulo.error.message}`);
    return noMes;
  }

  const alvos = expandRule(monitor.rule, { today, horizonWeeks: SEMANAS_DO_INTERVALO }).filter(
    (t) => t.date >= total.inicio && t.date <= total.fim,
  );
  const horarios = horariosDaJanela(alvos);
  const outra = await precosDaOutraFonte(client, monitor, total, now);
  let feitas = 0;
  for (const intervalo of intervalos) {
    if (feitas && relogio() - inicio > PRAZO_DO_SEGUNDO_PEDACO_MS) break;
    // A linha é gravada ANTES da busca: se outra checagem do mesmo monitor chegou
    // primeiro, o banco recusa e nada é buscado; e a busca cortada no meio fica contada.
    const reserva = await client
      .from(TABELA)
      .insert({
        ...base,
        range_start: intervalo.inicio,
        range_end: intervalo.fim,
        requests: 1,
        searches_left_before: saldo,
        time_filter: horarios,
        error: "sem resposta",
      })
      .select("id")
      .single();
    if (reserva.error?.code === "23505") break;
    if (reserva.error) throw new Error(`${TABELA}: ${reserva.error.message}`);
    feitas++;
    const lido = await buscarCalendario(
      {
        origin: monitor.origin.trim(),
        destination: monitor.destination.trim(),
        inicio: intervalo.inicio,
        fim: intervalo.fim,
        directOnly: !monitor.allow_connections,
        horarios,
      },
      key,
      f,
    );
    saldo = await saldoDe();
    const interesse = alvos
      .map((t) => t.date)
      .filter((d) => d >= intervalo.inicio && d <= intervalo.fim);
    const grava = await client
      .from(TABELA)
      .update({ searches_left_after: saldo, ...resultadoDaBusca(lido, interesse, outra) })
      .eq("id", z.object({ id: z.number() }).parse(reserva.data).id)
      .eq("user_id", monitor.user_id);
    if (grava.error) throw new Error(`${TABELA}: ${grava.error.message}`);
  }
  return noMes + feitas;
}

/**
 * Roda o piloto do calendário para o monitor, se ainda não rodou hoje, e devolve quantas
 * buscas de calendário a pessoa já fez no mês (para o teto mensal do app). Nunca lança:
 * se algo falhar, registra a falha e devolve só a contagem; se nem contar der, devolve
 * null (quem chama não sabe a cota e não busca).
 */
export async function rodarPilotoDoCalendario(
  client: SupabaseClient,
  monitor: MonitorConfig & { user_id: string },
  key: string,
  now: string,
  usadasPorDataNoMes: number,
  f: FetchLike = fetch,
  relogio: () => number = Date.now,
): Promise<number | null> {
  try {
    return await rodada(client, monitor, key, now, usadasPorDataNoMes, f, relogio);
  } catch (e) {
    await registrarFalha("precos:piloto-do-calendario", e);
    return buscasDesde(client, monitor.user_id, monthStart(now)).catch(() => null);
  }
}
