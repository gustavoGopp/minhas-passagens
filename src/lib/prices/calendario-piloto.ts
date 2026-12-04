import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { airportTimeZone } from "@/lib/airports";
import { registrarFalha } from "@/lib/falhas";
import type { HolidayEvent } from "@/lib/holidays/types";
import { utcToLocal } from "@/lib/trips/time";
import {
  candidatas,
  datasComVoo,
  escolherDatas,
  faixaDasDatas,
  intervaloDoCalendario,
  lerMarca,
  marcaDaBusca,
  rodizio,
  vagasDaRota,
  type BuscaAnterior,
  type Candidata,
} from "./calendario";
import type { DataDoGoogle } from "./check";
import { monthStart, serpapiAllowance } from "./hybrid";
import { regraGravadaSchema } from "./linha";
import { serpapiSearchesLeft } from "./providers/serpapi";
import { buscarCalendario, type LeituraDoCalendario } from "./providers/serpapi-calendario";
import type { FetchLike } from "./providers/types";
import { expandRule } from "./rule";
import type { MonitorConfig, Target } from "./types";

// Busca do Google de 2 a 5 meses à frente (regra aprovada pelo dono em 04/12; a tabela
// de exemplos está em calendario.test.ts). Uma vez por dia, por pessoa e por rota:
//   1. uma busca de calendário (menor preço de cada dia de hoje+60 a hoje+150);
//   2. as datas-alvo mais baratas dos monitores da rota são escolhidas para a busca por
//      data (até 4 por pessoa por dia), e cada monitor faz as suas na própria checagem.
// Tudo fica em price_calendar_pilot: a linha do calendário (só contagens), gravada no
// monitor mais antigo da rota (o índice único da tabela garante uma por rota e dia), e
// uma linha por busca por data (intervalo de um dia), com o preço do calendário na hora.
// As buscas contam no teto mensal do app; na dúvida (saldo ou contagem), não busca.

const TABELA = "price_calendar_pilot";
/** Semanas que cobrem os 150 dias, para achar as datas-alvo de cada monitor. */
const SEMANAS_DA_FAIXA = 22;
const A_ESPERA = "à espera";
const SEM_RESPOSTA = "sem resposta";

// O agendador tem 60 s por execução e isto roda antes da checagem normal. Por isso as
// esperas são curtas (o calendário tem 10 s, em serpapi-calendario.ts), a segunda
// tentativa do calendário só sai se a primeira foi rápida e, se o calendário demorou,
// a checagem faz só uma leva de duas buscas por data.
const ESPERA_DO_SALDO_MS = 3_000;
const PRAZO_DA_SEGUNDA_TENTATIVA_MS = 6_000;
const PRAZO_DAS_QUATRO_DATAS_MS = 12_000;
export const ESPERA_DA_BUSCA_POR_DATA_MS = 8_000;

const monitorSchema = z.object({
  id: z.string(),
  origin: z.string().transform((s) => s.trim()),
  destination: z.string().transform((s) => s.trim()),
  rule: regraGravadaSchema,
  horizon_weeks: z.coerce.number(),
  allow_connections: z.boolean(),
  created_at: z.string(),
});
type MonitorDaRota = z.output<typeof monitorSchema>;

const linhaSchema = z.object({
  id: z.number(),
  monitor_id: z.string(),
  round_date: z.string(),
  range_start: z.string(),
  range_end: z.string(),
  requests: z.number(),
  error: z.string().nullable(),
  fields: z.string().nullable(),
});
const trechoSchema = z.object({
  airline: z.string(),
  origin: z.string(),
  destination: z.string(),
  departs_at: z.string(),
  bookings: z.object({ status: z.string() }),
});
const COLUNAS = "id, monitor_id, round_date, range_start, range_end, requests, error, fields";

/** Uma data que este monitor busca no Google nesta checagem (linha já reservada). */
export interface DataEscolhida {
  linhaId: number;
  target: Target;
  calCents: number | null;
}

export interface GoogleDoDia {
  datas: DataEscolhida[];
  /** Por que não buscou, ou buscou menos (ex.: "cota do mês"); null se correu tudo. */
  motivo: string | null;
}

interface Contexto {
  client: SupabaseClient;
  monitor: MonitorConfig & { user_id: string };
  key: string;
  now: string;
  today: string;
  /** Buscas por data do piloto antigo no mês (price_checks), que contam no mesmo teto. */
  usadasAntes: number;
  holidays: HolidayEvent[];
  f: FetchLike;
  relogio: () => number;
  inicio: number;
}

const rotaDe = (m: { origin: string; destination: string }) =>
  `${m.origin.trim()}|${m.destination.trim()}`;

function falhou(error: { message: string } | null) {
  if (error) throw new Error(`${TABELA}: ${error.message}`);
}

/** Quanto ainda cabe: teto do mês do app e saldo da SerpApi. Sem saber o saldo, nada. */
async function cota(ctx: Contexto) {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select("requests")
    .eq("user_id", ctx.monitor.user_id)
    .gte("checked_at", monthStart(ctx.now));
  falhou(error);
  const noMes = z
    .array(z.object({ requests: z.number() }))
    .parse(data ?? [])
    .reduce((n, l) => n + l.requests, 0);
  const saldo = await serpapiSearchesLeft(ctx.key, (url, init) =>
    ctx.f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DO_SALDO_MS) }),
  );
  const cabem = serpapiAllowance({ usedThisMonth: ctx.usadasAntes + noMes, searchesLeft: saldo });
  const motivo = saldo === null ? "saldo desconhecido" : cabem < 1 ? "cota do mês" : null;
  return { saldo, cabem: motivo ? 0 : cabem, motivo };
}

/** Datas-alvo do monitor na faixa (o feriadão fica no próprio horizonte do monitor). */
function alvosDe(m: Pick<MonitorDaRota, "rule" | "horizon_weeks">, ctx: Contexto): Target[] {
  const faixa = faixaDasDatas(ctx.today);
  return expandRule(m.rule, {
    today: ctx.today,
    horizonWeeks: m.rule.kind === "holiday" ? m.horizon_weeks : SEMANAS_DA_FAIXA,
    holidays: ctx.holidays,
  }).filter((t) => t.date >= faixa.inicio && t.date <= faixa.fim);
}

/** Monitores ativos da pessoa no Travelpayouts (o desta checagem sempre entra). */
async function monitoresDaPessoa(ctx: Contexto): Promise<MonitorDaRota[]> {
  const { data, error } = await ctx.client
    .from("price_monitors")
    .select("id, origin, destination, rule, horizon_weeks, allow_connections, created_at")
    .eq("user_id", ctx.monitor.user_id)
    .eq("provider", "travelpayouts")
    .or(`active.eq.true,id.eq.${ctx.monitor.id}`);
  if (error) throw new Error(`price_monitors: ${error.message}`);
  // Monitor com a regra fora do formato fica de fora, sem travar os outros.
  return (data ?? [])
    .flatMap((m) => {
      const lido = monitorSchema.safeParse(m);
      return lido.success ? [lido.data] : [];
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

/** Dias em que a pessoa já tem voo ativo nesta rota, dentro da faixa. */
async function voosNaRota(ctx: Contexto): Promise<Set<string>> {
  const faixa = faixaDasDatas(ctx.today);
  const { data, error } = await ctx.client
    .from("flights")
    .select("airline, origin, destination, departs_at, bookings!inner(status)")
    .eq("user_id", ctx.monitor.user_id)
    .gte("departs_at", `${faixa.inicio}T00:00:00Z`)
    .lte("departs_at", `${faixa.fim}T23:59:59Z`)
    .limit(1000);
  if (error) throw new Error(`flights: ${error.message}`);
  const trechos = z.array(trechoSchema).parse(data ?? []);
  return datasComVoo(
    trechos.map((t) => ({ ...t, status: t.bookings.status })),
    ctx.monitor,
  );
}

/** Buscas por data já feitas (com resposta) pelos monitores da rota, nas datas da faixa. */
async function buscasAnteriores(ctx: Contexto, ids: string[]): Promise<BuscaAnterior[]> {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select(COLUNAS)
    .eq("user_id", ctx.monitor.user_id)
    .in("monitor_id", ids)
    .gte("range_start", faixaDasDatas(ctx.today).inicio)
    .gt("requests", 0)
    .is("error", null)
    .order("round_date", { ascending: false })
    .limit(1000);
  falhou(error);
  return z
    .array(linhaSchema)
    .parse(data ?? [])
    .filter((l) => l.range_start === l.range_end && lerMarca(l.fields).porData)
    .map((l) => ({
      monitorId: l.monitor_id,
      date: l.range_start,
      roundDate: l.round_date,
      calCents: lerMarca(l.fields).calCents,
    }));
}

/** O que a leitura do calendário vira na linha (só contagens e nomes de campos). */
function resultadoDoCalendario(lido: LeituraDoCalendario, interesse: string[]) {
  if (lido.tipo === "erro")
    return { interest_dates: interesse.length, error: lido.mensagem.slice(0, 200) };
  if (lido.tipo === "formato")
    return {
      interest_dates: interesse.length,
      error: "formato inesperado",
      fields: lido.campos.join(", ").slice(0, 300),
    };
  const comPreco = new Set(lido.precos.map((p) => p.date));
  return {
    dates_returned: lido.devolvidas,
    dates_priced: lido.precos.length,
    dates_refused: lido.recusadas,
    first_date: lido.precos[0]?.date ?? null,
    last_date: lido.precos.at(-1)?.date ?? null,
    interest_dates: interesse.length,
    interest_priced: interesse.filter((d) => comPreco.has(d)).length,
    error: lido.precos.length ? null : "nenhuma data com preço",
    fields: lido.campos.join(", ").slice(0, 300),
  };
}

const semResultado = (lido: LeituraDoCalendario) =>
  lido.tipo === "erro" ? lido.semResultado : lido.tipo === "ok" && !lido.precos.length;

/**
 * A busca de calendário da rota, uma por dia. Devolve os preços por data; mapa vazio se
 * a SerpApi respondeu sem preço (a rota vai para o rodízio); null se não é para escolher
 * datas agora (sem cota, sem resposta, ou outra checagem já está cuidando da rota).
 */
async function calendarioDaRota(
  ctx: Contexto,
  rota: MonitorDaRota[],
  interesse: string[],
): Promise<{ precos: Map<string, number> | null; motivo: string | null }> {
  const pedido = intervaloDoCalendario(ctx.today);
  const base = {
    user_id: ctx.monitor.user_id,
    monitor_id: rota[0].id,
    round_date: ctx.today,
    checked_at: ctx.now,
    range_start: pedido.inicio,
    range_end: pedido.fim,
  };
  const { saldo, cabem, motivo } = await cota(ctx);
  if (motivo) {
    // Rodada pulada: fica anotada (e vale como a rodada do dia), sem gastar busca.
    const pulo = await ctx.client
      .from(TABELA)
      .insert({ ...base, requests: 0, searches_left_before: saldo, error: motivo });
    // 23505: outra checagem da mesma rota já anotou a rodada de hoje.
    if (pulo.error?.code !== "23505") falhou(pulo.error);
    return { precos: null, motivo };
  }
  // A linha é gravada ANTES da busca: se outra checagem da rota chegou primeiro, o banco
  // recusa e nada é buscado; e a busca cortada no meio fica contada.
  const reserva = await ctx.client
    .from(TABELA)
    .insert({ ...base, requests: 1, searches_left_before: saldo, error: SEM_RESPOSTA })
    .select("id")
    .single();
  if (reserva.error?.code === "23505") return { precos: null, motivo: null };
  falhou(reserva.error);
  const id = z.object({ id: z.number() }).parse(reserva.data).id;
  const q = {
    origin: rota[0].origin,
    destination: rota[0].destination,
    inicio: pedido.inicio,
    fim: pedido.fim,
    // Sem filtro de horário: é o menor preço do dia inteiro, para todos os monitores da rota.
    horarios: null,
  };
  const soDireto = rota.every((m) => !m.allow_connections);
  let lido = await buscarCalendario({ ...q, directOnly: soDireto }, ctx.key, ctx.f);
  if (
    semResultado(lido) &&
    soDireto &&
    cabem >= 2 &&
    ctx.relogio() - ctx.inicio <= PRAZO_DA_SEGUNDA_TENTATIVA_MS
  ) {
    // Sem resultado: uma tentativa sem o filtro de voo direto, contada antes de sair.
    const conta = await ctx.client
      .from(TABELA)
      .update({ requests: 2, time_filter: "sem filtro de direto" })
      .eq("id", id)
      .eq("user_id", ctx.monitor.user_id);
    falhou(conta.error);
    lido = await buscarCalendario({ ...q, directOnly: false }, ctx.key, ctx.f);
  }
  const depois = await serpapiSearchesLeft(ctx.key, (url, init) =>
    ctx.f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DO_SALDO_MS) }),
  );
  const grava = await ctx.client
    .from(TABELA)
    .update({ searches_left_after: depois, ...resultadoDoCalendario(lido, interesse) })
    .eq("id", id)
    .eq("user_id", ctx.monitor.user_id);
  falhou(grava.error);
  if (lido.tipo === "ok")
    return { precos: new Map(lido.precos.map((p) => [p.date, p.priceCents])), motivo: null };
  // Rede, chave ou pane da SerpApi: hoje não há busca por data nesta rota.
  if (lido.tipo === "erro" && !lido.semResultado) return { precos: null, motivo: lido.mensagem };
  return { precos: new Map(), motivo: null };
}

/** A rodada do dia da rota: calendário e escolha das datas de todos os monitores dela. */
async function rodadaDaRota(ctx: Contexto, hoje: z.output<typeof linhaSchema>[]) {
  const todos = await monitoresDaPessoa(ctx);
  const rota = todos.filter((m) => rotaDe(m) === rotaDe(ctx.monitor));
  if (!rota.some((m) => m.id === ctx.monitor.id)) return null;
  const comCalendario = new Set(
    hoje.filter((l) => l.range_end > l.range_start).map((l) => l.monitor_id),
  );
  if (comCalendario.has(rota[0].id)) return null;

  const alvos = rota.map((m) => ({ id: m.id, datas: alvosDe(m, ctx).map((t) => t.date) }));
  const interesse = [...new Set(alvos.flatMap((a) => a.datas))];
  // Rota sem data-alvo de 2 a 5 meses à frente não gasta a busca de calendário.
  if (!interesse.length) return null;

  // O teto de 4 por dia é da pessoa: divide-se entre as rotas com data-alvo na faixa
  // que ainda não rodaram hoje.
  const primeiroDaRota = new Map<string, string>();
  for (const m of todos) if (!primeiroDaRota.has(rotaDe(m))) primeiroDaRota.set(rotaDe(m), m.id);
  const comAlvo = new Set(todos.filter((m) => alvosDe(m, ctx).length).map(rotaDe));
  const semRodada = [...primeiroDaRota].filter(
    ([r, id]) => comAlvo.has(r) && !comCalendario.has(id),
  ).length;
  const escolhidasHoje = hoje.filter(
    (l) => l.range_start === l.range_end && lerMarca(l.fields).porData,
  ).length;
  const vagas = vagasDaRota(escolhidasHoje, semRodada);

  const { precos, motivo } = await calendarioDaRota(ctx, rota, interesse);
  if (!precos || vagas < 1) return motivo;

  const [comVoo, anteriores] = await Promise.all([
    voosNaRota(ctx),
    buscasAnteriores(
      ctx,
      rota.map((m) => m.id),
    ),
  ]);
  const faixa = faixaDasDatas(ctx.today);
  const escolhidas: Candidata[] = precos.size
    ? escolherDatas(
        alvos.flatMap((a) =>
          candidatas({ monitorId: a.id, alvos: a.datas, faixa, precos, comVoo }),
        ),
        anteriores,
        ctx.today,
        vagas,
      )
    : rodizio(
        alvos.flatMap((a) =>
          a.datas.filter((d) => !comVoo.has(d)).map((date) => ({ monitorId: a.id, date })),
        ),
        anteriores,
        ctx.today,
        vagas,
      );
  if (!escolhidas.length) return motivo;
  // As escolhas ficam "à espera": cada monitor busca as suas na própria checagem.
  const espera = await ctx.client.from(TABELA).upsert(
    escolhidas.map((c) => ({
      user_id: ctx.monitor.user_id,
      monitor_id: c.monitorId,
      round_date: ctx.today,
      checked_at: ctx.now,
      range_start: c.date,
      range_end: c.date,
      requests: 0,
      error: A_ESPERA,
      fields: marcaDaBusca(c.calCents),
    })),
    { onConflict: "monitor_id,round_date,range_start", ignoreDuplicates: true },
  );
  falhou(espera.error);
  return motivo;
}

/** As datas à espera deste monitor: reserva cada linha (conta a busca) antes de buscar. */
async function minhasDatas(ctx: Contexto): Promise<GoogleDoDia> {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select(COLUNAS)
    .eq("monitor_id", ctx.monitor.id)
    .eq("user_id", ctx.monitor.user_id)
    .eq("round_date", ctx.today)
    .eq("requests", 0)
    .eq("error", A_ESPERA)
    .order("id");
  falhou(error);
  const espera = z
    .array(linhaSchema)
    .parse(data ?? [])
    .filter((l) => l.range_start === l.range_end && lerMarca(l.fields).porData);
  if (!espera.length) return { datas: [], motivo: null };

  const { saldo, cabem, motivo } = await cota(ctx);
  if (motivo) return { datas: [], motivo };
  const comTempo = ctx.relogio() - ctx.inicio <= PRAZO_DAS_QUATRO_DATAS_MS;
  const limite = Math.min(cabem, comTempo ? espera.length : 2);
  const janelas = new Map(alvosDe(ctx.monitor, ctx).map((t) => [t.date, t]));
  const datas: DataEscolhida[] = [];
  for (const l of espera.slice(0, limite)) {
    const target = janelas.get(l.range_start);
    // A regra do monitor mudou depois da escolha: a data não é mais dele.
    if (!target) continue;
    const reserva = await ctx.client
      .from(TABELA)
      .update({
        requests: 1,
        error: SEM_RESPOSTA,
        checked_at: ctx.now,
        searches_left_before: saldo,
      })
      .eq("id", l.id)
      .eq("user_id", ctx.monitor.user_id)
      .eq("requests", 0)
      .select("id");
    falhou(reserva.error);
    // Linha já reservada por outra checagem do mesmo monitor: não busca de novo.
    if (reserva.data?.length)
      datas.push({ linhaId: l.id, target, calCents: lerMarca(l.fields).calCents });
  }
  return { datas, motivo: cabem < espera.length ? "cota do mês" : null };
}

async function rodada(ctx: Contexto): Promise<GoogleDoDia> {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select(COLUNAS)
    .eq("user_id", ctx.monitor.user_id)
    .eq("round_date", ctx.today);
  falhou(error);
  const motivoDaRota = await rodadaDaRota(ctx, z.array(linhaSchema).parse(data ?? []));
  const minhas = await minhasDatas(ctx);
  return { datas: minhas.datas, motivo: minhas.motivo ?? motivoDaRota };
}

/**
 * Roda a parte do Google desta checagem e devolve as datas que o monitor busca agora (já
 * contadas na cota). Nunca lança: se algo falhar, registra a falha e não busca nada.
 */
export async function rodarGoogleDoDia(
  client: SupabaseClient,
  monitor: MonitorConfig & { user_id: string },
  key: string,
  now: string,
  usadasAntes: number,
  holidays: HolidayEvent[],
  f: FetchLike = fetch,
  relogio: () => number = Date.now,
): Promise<GoogleDoDia> {
  try {
    const today = utcToLocal(now, airportTimeZone(monitor.origin) ?? "America/Sao_Paulo").slice(
      0,
      10,
    );
    return await rodada({
      client,
      monitor,
      key,
      now,
      today,
      usadasAntes,
      holidays,
      f,
      relogio,
      inicio: relogio(),
    });
  } catch (e) {
    await registrarFalha("precos:piloto-do-calendario", e);
    return { datas: [], motivo: "falha na rodada do Google" };
  }
}

/**
 * Anota em cada linha o que a busca por data deu: se respondeu, se achou voo nos filtros
 * do monitor e a diferença para o preço do calendário. Nunca lança.
 */
export async function anotarBuscasPorData(
  client: SupabaseClient,
  userId: string,
  datas: DataEscolhida[],
  google: DataDoGoogle[] | null,
): Promise<void> {
  try {
    const porData = new Map((google ?? []).map((g) => [g.date, g]));
    const gravadas = await Promise.all(
      datas.map((d) => {
        const g = porData.get(d.target.date);
        const menor = g?.menorCents ?? null;
        return client
          .from(TABELA)
          .update({
            error: !g || g.falhou ? "falha na consulta" : null,
            dates_returned: g?.respondeu ? 1 : 0,
            dates_priced: menor === null ? 0 : 1,
            median_diff_cents: menor === null || d.calCents === null ? null : menor - d.calCents,
          })
          .eq("id", d.linhaId)
          .eq("user_id", userId);
      }),
    );
    for (const g of gravadas) falhou(g.error);
  } catch (e) {
    await registrarFalha("precos:piloto-do-calendario", e);
  }
}
