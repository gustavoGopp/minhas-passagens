import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { airportTimeZone } from "@/lib/airports";
import { registrarFalha } from "@/lib/falhas";
import { addDays } from "@/lib/holidays/dates";
import type { HolidayEvent } from "@/lib/holidays/types";
import { utcToLocal } from "@/lib/trips/time";
import {
  A_ESPERA,
  candidatas,
  DATAS_COM_VIAGEM_PROXIMA,
  DATAS_POR_DIA,
  datasComVoo,
  escolherDatas,
  faixaDasDatas,
  grupoDaBusca,
  intervaloDoCalendario,
  lerMarca,
  marcaDaBusca,
  rodizio,
  TABELA_DO_GOOGLE,
  vagasDaRota,
  type BuscaAnterior,
  type Candidata,
} from "./calendario";
import type { DataDoGoogle } from "./check";
import { buscasDeCompraNoMes } from "./cota";
import { guardarCalendario } from "./google-do-dia";
import { COTA_DO_MES, CHAVE_RECUSADA } from "./google-parado";
import { monthStart, serpapiAllowance } from "./hybrid";
import { regraGravadaSchema } from "./linha";
import { consultarSaldo } from "./providers/serpapi";
import { buscarCalendario, type LeituraDoCalendario } from "./providers/serpapi-calendario";
import type { FetchLike } from "./providers/types";
import { semUsoSchema } from "@/lib/trips/sem-uso";
import { datasResolvidas, voosNoTrecho, type VooNoTrecho } from "./resolvidas";
import { expandRule } from "./rule";
import type { MonitorConfig, Target } from "./types";
import { reservaDaRotina } from "./rotina-no-google";
import { escolherViagemDoDia } from "./viagem-do-dia";
import { lerMarcaPerto, marcaPerto } from "./viagens-proximas";

// Busca do Google de 2 a 5 meses à frente (regra aprovada pelo dono em 04/12; a tabela
// de exemplos está em calendario.test.ts). Uma vez por dia, por pessoa e por rota:
//   1. uma busca de calendário (menor preço de cada dia de hoje+60 a hoje+150);
//   2. as datas-alvo mais baratas dos monitores da rota são escolhidas para a busca por
//      data (até 4 por pessoa por dia; 3 se há viagem próxima a olhar), e cada monitor faz as
//      suas na própria checagem. A viagem próxima (regra de 25/12) está em viagem-do-dia.ts.
// Tudo fica em price_calendar_pilot: a linha do calendário (só contagens), gravada no
// monitor mais antigo da rota (o índice único da tabela garante uma por rota e dia), e
// uma linha por busca por data (intervalo de um dia), com o preço do calendário na hora.
// As buscas contam no teto mensal do app; na dúvida (saldo ou contagem), não busca.

const TABELA = TABELA_DO_GOOGLE;
/** Semanas que cobrem os 150 dias, para achar as datas-alvo de cada monitor. */
const SEMANAS_DA_FAIXA = 22;
const SEM_FILTRO = "sem filtro de direto";
/** A tentativa sem o filtro de voo direto, se falhou, só se repete depois destes dias. */
const DIAS_ATE_TENTAR_DE_NOVO = 7;
const SEM_RESPOSTA = "sem resposta";
/** Origem das falhas de busca no registro (issue 131). Só contagens e motivos, sem rota. */
const ORIGEM_DA_FALHA = "precos:google";

// O agendador tem 60 s por execução, começa checagens até os 35 s, e isto roda antes da
// checagem normal. Por isso a parte do Google tem um teto de cerca de 15 s no pior caso:
// esperas curtas (o calendário tem 10 s, em serpapi-calendario.ts); a segunda tentativa
// do calendário só sai se a primeira foi rápida; o saldo é consultado uma vez por
// checagem (o "depois" é só medição e é pulado se já se passou o prazo); e as buscas por
// data só saem se tudo antes levou até 9 s, todas numa leva só de até 6 s (check.ts). Passou disso, ficam sem
// busca nesta checagem.
const ESPERA_DO_SALDO_MS = 3_000;
const PRAZO_DA_SEGUNDA_TENTATIVA_MS = 6_000;
const PRAZO_DAS_DATAS_MS = 9_000;
export const ESPERA_DA_BUSCA_POR_DATA_MS = 6_000;

const monitorSchema = z.object({
  id: z.string(),
  origin: z.string().transform((s) => s.trim()),
  destination: z.string().transform((s) => s.trim()),
  rule: regraGravadaSchema,
  horizon_weeks: z.coerce.number(),
  allow_connections: z.boolean(),
  frequency: z.string(),
  created_at: z.string(),
  active: z.boolean(),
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
  arrives_at: z.string().nullable(),
  sem_uso: semUsoSchema.nullable(),
  bookings: z.object({ status: z.string() }),
});
const COLUNAS = "id, monitor_id, round_date, range_start, range_end, requests, error, fields";

/** Uma data que este monitor busca no Google nesta checagem (linha já reservada). */
export interface DataEscolhida {
  linhaId: number;
  target: Target;
  calCents: number | null;
  /** De uma viagem dos próximos 60 dias (viagem-do-dia.ts), e não das datas distantes. */
  perto: boolean;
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
  /** Rotas da rotina: a manhã delas está em rotina-no-google-motor.ts. */
  daRotina: { origin: string; destination: string }[];
  /** Saldo da SerpApi já consultado nesta checagem (uma consulta só). */
  conta?: Awaited<ReturnType<typeof consultarSaldo>>;
}

const rotaDe = (m: { origin: string; destination: string }) =>
  `${m.origin.trim()}|${m.destination.trim()}`;

function falhou(error: { message: string } | null) {
  if (error) throw new Error(`${TABELA}: ${error.message}`);
}

const saldoDe = (ctx: Contexto) =>
  consultarSaldo(ctx.key, (url, init) =>
    ctx.f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DO_SALDO_MS) }),
  );

/**
 * O que a rota já sabe da tentativa sem o filtro de voo direto, pelos últimos dias:
 * "funciona" (hoje já busca sem filtro), "falhou" (hoje não tenta de novo) ou nada.
 */
async function tentativaRecente(ctx: Contexto, monitorId: string) {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select("round_date, error")
    .eq("monitor_id", monitorId)
    .eq("user_id", ctx.monitor.user_id)
    .eq("time_filter", SEM_FILTRO)
    .gte("round_date", addDays(ctx.today, -DIAS_ATE_TENTAR_DE_NOVO))
    .lt("round_date", ctx.today)
    .order("round_date", { ascending: false })
    .limit(1);
  falhou(error);
  const [ultima] = z.array(z.object({ error: z.string().nullable() })).parse(data ?? []);
  return !ultima ? null : ultima.error === null ? "funciona" : "falhou";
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
  const deCompra = await buscasDeCompraNoMes(ctx.client, ctx.monitor.user_id, ctx.now);
  if (ctx.conta === undefined) {
    ctx.conta = await saldoDe(ctx);
    if (ctx.conta.saldo === null && !ctx.conta.chaveRecusada)
      await registrarFalha(ORIGEM_DA_FALHA, "a SerpApi não informou o saldo");
  }
  const { saldo, chaveRecusada } = ctx.conta;
  const usedThisMonth = ctx.usadasAntes + noMes + deCompra;
  const livres = serpapiAllowance({ usedThisMonth, searchesLeft: saldo });
  // Os calendários da rotina até o fim do mês vêm antes de qualquer outra rota.
  const cabem = ctx.daRotina.length ? livres - reservaDaRotina(ctx.today) : livres;
  const semSaldo = chaveRecusada ? CHAVE_RECUSADA : "saldo desconhecido";
  const semCota = livres < 1 ? COTA_DO_MES : "buscas guardadas para a rotina";
  const motivo = saldo === null ? semSaldo : cabem < 1 ? semCota : null;
  return { saldo, cabem: motivo ? 0 : cabem, motivo };
}

/** Datas-alvo do monitor na faixa (o feriadão fica no próprio horizonte do monitor). */
export function alvosDe(
  m: Pick<MonitorDaRota, "rule" | "horizon_weeks">,
  ctx: { today: string; holidays: HolidayEvent[] },
): Target[] {
  const { inicio } = faixaDasDatas(ctx.today);
  return alvosBuscaveis(m, ctx).filter((t) => t.date >= inicio);
}

/** As datas-alvo em que uma busca do Google serve ao monitor: de amanhã ao fim da faixa. */
export function alvosBuscaveis(
  m: Pick<MonitorDaRota, "rule" | "horizon_weeks">,
  ctx: { today: string; holidays: HolidayEvent[] },
): Target[] {
  const { fim } = faixaDasDatas(ctx.today);
  return expandRule(m.rule, {
    today: ctx.today,
    horizonWeeks: m.rule.kind === "holiday" ? m.horizon_weeks : SEMANAS_DA_FAIXA,
    holidays: ctx.holidays,
  }).filter((t) => t.date <= fim);
}

/** Monitores da pessoa no Travelpayouts, do mais antigo para o mais novo (com os pausados). */
async function monitoresDaPessoa(ctx: Contexto): Promise<MonitorDaRota[]> {
  const { data, error } = await ctx.client
    .from("price_monitors")
    .select(
      "id, origin, destination, rule, horizon_weeks, allow_connections, frequency, created_at, active",
    )
    .eq("user_id", ctx.monitor.user_id)
    .eq("provider", "travelpayouts")
    // Rota de outra pessoa não divide as vagas do dia (aba Pessoas, exemplo 13).
    .is("para", null);
  if (error) throw new Error(`price_monitors: ${error.message}`);
  // Monitor com a regra fora do formato fica de fora, sem travar os outros.
  return (data ?? [])
    .flatMap((m) => {
      const lido = monitorSchema.safeParse(m);
      return lido.success ? [lido.data] : [];
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

/** Voos ativos da pessoa nesta rota (aeroporto exato, tabela de 04/12), dentro da faixa. */
async function voosNaRota(ctx: Contexto): Promise<VooNoTrecho[]> {
  const faixa = faixaDasDatas(ctx.today);
  const { data, error } = await ctx.client
    .from("flights")
    .select("airline, origin, destination, departs_at, arrives_at, sem_uso, bookings!inner(status)")
    .eq("user_id", ctx.monitor.user_id)
    // Um dia de folga em cada ponta: o dia do voo é o local do aeroporto, não o de UTC.
    .gte("departs_at", `${addDays(faixa.inicio, -1)}T00:00:00Z`)
    .lte("departs_at", `${addDays(faixa.fim, 1)}T23:59:59Z`)
    .limit(1000);
  if (error) throw new Error(`flights: ${error.message}`);
  const trechos = z
    .array(trechoSchema)
    .parse(data ?? [])
    .map((t) => ({ ...t, status: t.bookings.status }));
  const naRota = datasComVoo(trechos, ctx.monitor);
  return voosNoTrecho(trechos, ctx.monitor).filter((v) => naRota.has(v.dia));
}

/** Buscas por data já feitas (com resposta) pelos monitores da rota, nas datas da faixa. */
async function buscasAnteriores(ctx: Contexto, rota: MonitorDaRota[]): Promise<BuscaAnterior[]> {
  const grupoDe = new Map(rota.map((m) => [m.id, grupoDaBusca(m)]));
  const { data, error } = await ctx.client
    .from(TABELA)
    .select(COLUNAS)
    .eq("user_id", ctx.monitor.user_id)
    .in("monitor_id", [...grupoDe.keys()])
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
      grupo: grupoDe.get(l.monitor_id),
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
  const tentativa = soDireto ? await tentativaRecente(ctx, rota[0].id) : null;
  // Sem o filtro de direto já funcionou nesta rota: vai direto assim, com 1 busca.
  const comFiltro = soDireto && tentativa !== "funciona";
  if (soDireto && !comFiltro) {
    const marca = await ctx.client
      .from(TABELA)
      .update({ time_filter: SEM_FILTRO })
      .eq("id", id)
      .eq("user_id", ctx.monitor.user_id);
    falhou(marca.error);
  }
  let direto = comFiltro;
  let lido = await buscarCalendario({ ...q, directOnly: direto }, ctx.key, ctx.f);
  if (
    semResultado(lido) &&
    comFiltro &&
    tentativa !== "falhou" &&
    cabem >= 2 &&
    ctx.relogio() - ctx.inicio <= PRAZO_DA_SEGUNDA_TENTATIVA_MS
  ) {
    // Sem resultado: uma tentativa sem o filtro de voo direto, contada antes de sair.
    const conta = await ctx.client
      .from(TABELA)
      .update({ requests: 2, time_filter: SEM_FILTRO })
      .eq("id", id)
      .eq("user_id", ctx.monitor.user_id);
    falhou(conta.error);
    direto = false;
    lido = await buscarCalendario({ ...q, directOnly: direto }, ctx.key, ctx.f);
  }
  // O saldo depois da busca é só medição do custo: sem tempo, fica sem.
  const depois = ctx.relogio() - ctx.inicio <= PRAZO_DAS_DATAS_MS ? await saldoDe(ctx) : null;
  if (depois?.saldo != null) ctx.conta = depois;
  const grava = await ctx.client
    .from(TABELA)
    .update({
      searches_left_after: depois?.saldo ?? null,
      ...resultadoDoCalendario(lido, interesse),
    })
    .eq("id", id)
    .eq("user_id", ctx.monitor.user_id);
  falhou(grava.error);
  if (lido.tipo === "ok") {
    const trecho = { userId: ctx.monitor.user_id, origin: q.origin, destination: q.destination };
    await guardarCalendario(ctx.client, { ...trecho, hoje: ctx.today }, lido.precos, direto);
    return { precos: new Map(lido.precos.map((p) => [p.date, p.priceCents])), motivo: null };
  }
  const recusou = lido.tipo === "erro" && lido.mensagem === CHAVE_RECUSADA;
  if (!recusou && (lido.tipo === "formato" || !lido.semResultado))
    await registrarFalha(
      ORIGEM_DA_FALHA,
      `busca de calendário: ${lido.tipo === "formato" ? "formato inesperado" : lido.mensagem}`,
    );
  // Rede, chave, pane da SerpApi ou resposta fora do formato: na dúvida, hoje não há
  // busca por data nesta rota.
  if (lido.tipo === "formato") return { precos: null, motivo: "formato inesperado" };
  if (!lido.semResultado) return { precos: null, motivo: lido.mensagem };
  return { precos: new Map(), motivo: null };
}

/** A rodada do dia da rota: calendário e escolha das datas de todos os monitores dela. */
async function rodadaDaRota(
  ctx: Contexto,
  hoje: z.output<typeof linhaSchema>[],
  cadastrados: MonitorDaRota[],
  temViagemProxima: boolean,
) {
  // Participam os ativos (e o desta checagem, se foi pedido "Verificar agora" num pausado).
  const todos = cadastrados.filter((m) => m.active || m.id === ctx.monitor.id);
  const rota = todos.filter((m) => rotaDe(m) === rotaDe(ctx.monitor));
  if (!rota.some((m) => m.id === ctx.monitor.id)) return null;
  // A rodada do dia vale para a rota, mesmo se o monitor que a guardou foi pausado depois.
  const rotaDoMonitor = new Map(cadastrados.map((m) => [m.id, rotaDe(m)]));
  const rotasComCalendario = new Set(
    hoje.filter((l) => l.range_end > l.range_start).map((l) => rotaDoMonitor.get(l.monitor_id)),
  );
  if (rotasComCalendario.has(rotaDe(ctx.monitor))) return null;

  // Monitores que dividem a busca de uma data: quem está sendo checado agora a faz já; depois
  // os de todo dia. O semanal fica por último: se não for checado hoje, a busca não sai.
  const vez = (m: MonitorDaRota) =>
    m.id === ctx.monitor.id ? 0 : m.frequency === "weekly" ? 2 : 1;
  const alvos = [...rota]
    .sort((a, b) => vez(a) - vez(b))
    .map((m) => ({
      id: m.id,
      rule: m.rule,
      grupo: grupoDaBusca(m),
      datas: alvosDe(m, ctx).map((t) => t.date),
    }));
  const interesse = [...new Set(alvos.flatMap((a) => a.datas))];
  // Rota sem data-alvo de 2 a 5 meses à frente não gasta a busca de calendário.
  if (!interesse.length) return null;

  // O teto de 4 por dia é da pessoa: divide-se entre as rotas com data-alvo na faixa
  // que ainda não rodaram hoje.
  const comAlvo = new Set(todos.filter((m) => alvosDe(m, ctx).length).map(rotaDe));
  const semRodada = [...comAlvo].filter((r) => !rotasComCalendario.has(r)).length;
  const escolhidasHoje = hoje.filter(
    (l) => l.range_start === l.range_end && lerMarca(l.fields).porData,
  ).length;
  const vagas = vagasDaRota(escolhidasHoje, semRodada, {
    teto: temViagemProxima ? DATAS_COM_VIAGEM_PROXIMA : DATAS_POR_DIA,
    dia: temViagemProxima ? ctx.today : null,
  });

  const { precos, motivo } = await calendarioDaRota(ctx, rota, interesse);
  if (!precos || vagas < 1) return motivo;

  const [voos, anteriores] = await Promise.all([voosNaRota(ctx), buscasAnteriores(ctx, rota)]);
  // Quem já comprou a ida de segunda também não precisa do preço do domingo.
  const semCompra = alvos.map((a) => ({
    ...a,
    comVoo: datasResolvidas(a.rule, a.datas, voos, ctx.holidays),
  }));
  const faixa = faixaDasDatas(ctx.today);
  const escolhidas: Candidata[] = precos.size
    ? escolherDatas(
        semCompra.flatMap(({ id, grupo, datas, comVoo }) =>
          candidatas({ monitorId: id, grupo, alvos: datas, faixa, precos, comVoo }),
        ),
        anteriores,
        ctx.today,
        vagas,
      )
    : rodizio(
        semCompra.flatMap((a) =>
          a.datas
            .filter((d) => !a.comVoo.has(d))
            .map((date) => ({ monitorId: a.id, grupo: a.grupo, date })),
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
    .filter(
      (l) =>
        l.range_start === l.range_end &&
        (lerMarca(l.fields).porData || lerMarcaPerto(l.fields).perto),
    );
  if (!espera.length) return { datas: [], motivo: null };

  const { saldo, cabem, motivo } = await cota(ctx);
  if (motivo) return { datas: [], motivo };
  // O Google já demorou demais nesta checagem: as datas ficam sem busca desta vez.
  if (ctx.relogio() - ctx.inicio > PRAZO_DAS_DATAS_MS) return { datas: [], motivo: "sem tempo" };
  const limite = Math.min(cabem, espera.length);
  const janelas = new Map(alvosBuscaveis(ctx.monitor, ctx).map((t) => [t.date, t]));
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
      datas.push({
        linhaId: l.id,
        target,
        calCents: lerMarca(l.fields).calCents,
        perto: lerMarcaPerto(l.fields).perto,
      });
  }
  return { datas, motivo: cabem < espera.length ? COTA_DO_MES : null };
}

async function rodada(ctx: Contexto): Promise<GoogleDoDia> {
  const { data, error } = await ctx.client
    .from(TABELA)
    .select(COLUNAS)
    .eq("user_id", ctx.monitor.user_id)
    .eq("round_date", ctx.today);
  falhou(error);
  const hoje = z.array(linhaSchema).parse(data ?? []);
  const rotina = new Set(ctx.daRotina.map(rotaDe));
  const cadastrados = (await monitoresDaPessoa(ctx)).filter((m) => !rotina.has(rotaDe(m)));
  // A primeira checagem do dia escolhe a viagem próxima, antes de dividir as vagas das
  // datas distantes: as dela saem primeiro se o mês estiver no fim das buscas.
  const jaEscolhida = hoje.some((l) => lerMarcaPerto(l.fields).perto);
  const { client, monitor, holidays, now, today } = ctx;
  const entrada = { client, userId: monitor.user_id, monitores: cadastrados, holidays, now, today };
  // Com as 4 distantes já escolhidas hoje, a viagem próxima espera amanhã: 7 buscas por dia.
  const distantes = hoje.filter((l) => lerMarca(l.fields).porData).length;
  const temViagemProxima =
    jaEscolhida ||
    (distantes <= DATAS_COM_VIAGEM_PROXIMA && (await escolherViagemDoDia(entrada)) > 0);
  const motivoDaRota = await rodadaDaRota(ctx, hoje, cadastrados, temViagemProxima);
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
  daRotina: { origin: string; destination: string }[] = [],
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
      daRotina,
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
  motivo: string | null = null,
): Promise<void> {
  try {
    const recusada = motivo === CHAVE_RECUSADA;
    const porData = new Map((google ?? []).map((g) => [g.date, g]));
    const gravadas = await Promise.all(
      datas.map((d) => {
        const g = porData.get(d.target.date);
        const menor = g?.menorCents ?? null;
        return client
          .from(TABELA)
          .update({
            error: !g || g.falhou ? (recusada ? CHAVE_RECUSADA : "falha na consulta") : null,
            dates_returned: g?.respondeu ? 1 : 0,
            dates_priced: menor === null ? 0 : 1,
            median_diff_cents: menor === null || d.calCents === null ? null : menor - d.calCents,
            ...(d.perto ? { fields: marcaPerto(menor) } : {}),
          })
          .eq("id", d.linhaId)
          .eq("user_id", userId);
      }),
    );
    const falhas = datas.filter((d) => porData.get(d.target.date)?.falhou ?? true).length;
    if (falhas && !recusada)
      await registrarFalha(
        ORIGEM_DA_FALHA,
        `${falhas} de ${datas.length} buscas por data falharam`,
      );
    for (const g of gravadas) falhou(g.error);
  } catch (e) {
    await registrarFalha("precos:piloto-do-calendario", e);
  }
}
