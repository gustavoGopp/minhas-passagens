import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import type { HolidayEvent } from "@/lib/holidays/types";
import type { Rotina } from "@/lib/semanas/semanas";
import { exigir } from "@/lib/supabase/exigir";
import { nearThreshold } from "./alerts";
import { lerMarca, marcaDaBusca, TABELA_DO_GOOGLE } from "./calendario";
import { alvosBuscaveis, type DataEscolhida, type GoogleDoDia } from "./calendario-piloto";
import { buscasQueCabem } from "./cota";
import { guardarNoHorario } from "./google-do-dia";
import { CHAVE_RECUSADA, COTA_DO_MES } from "./google-parado";
import { buscarCalendario, type LeituraDoCalendario } from "./providers/serpapi-calendario";
import type { FetchLike } from "./providers/types";
import { datasResolvidas, type VooNoTrecho } from "./resolvidas";
import {
  companhiasDe,
  datasParaVerOVoo,
  filtroDaBusca,
  fimDaRotina,
  noHorarioSchema,
  pedidosDaRotina,
  voosQueCabem,
  type PedidoDaRotina,
} from "./rotina-no-google";
import type { MonitorConfig, Target } from "./types";

// A manhã da rotina (dono, 28/12/2026), na checagem de cada monitor dela:
//   1. uma busca de calendário por horário, com todas as datas dos próximos 5 meses. Uma vez
//      por dia; se falhou, a checagem seguinte do dia tenta mais uma vez;
//   2. uma busca por data nas que cabem no teto e ainda faltam comprar, para saber o voo.
// As buscas são contadas em price_calendar_pilot antes de sair; na dúvida sobre a cota, nada
// é buscado e fica o preço de antes, com a data dele.

const SEM_PRECO = "nenhuma data com preço";
const SEM_RESPOSTA = "sem resposta";
/** Uma checagem começada há menos do que isto ainda pode estar buscando. */
const AINDA_BUSCANDO_MS = 5 * 60_000;
/** O agendador tem 60 s para tudo: passou disto, as buscas por data ficam para amanhã. */
const PRAZO_DOS_VOOS_MS = 9_000;
const ORIGEM_DA_FALHA = "precos:google";

export interface ManhaDaRotina extends GoogleDoDia {
  /** O preço do Google de hoje em cada data, nos horários da pessoa. */
  precos: Map<string, number>;
  /** O que dizer do monitor se o Google não respondeu; null se deu certo. */
  erro: string | null;
}

export const monitoresDaRotina = (r: Rotina | null | undefined) =>
  [r?.ida, r?.volta].flatMap((s) => s?.monitores ?? []);

interface Entrada {
  client: SupabaseClient;
  monitor: MonitorConfig & { user_id: string };
  rotina: Rotina;
  key: string;
  now: string;
  /** O dia de hoje no aeroporto de origem. */
  today: string;
  holidays: HolidayEvent[];
  diasDeFeriado?: Target[];
  voosNoTrecho?: VooNoTrecho[];
  semViagem?: Set<string>;
  /** Estas datas ganham a busca do voo agora ("Verificar agora" num trecho). */
  pedidas?: string[];
}

const linhaSchema = z.object({
  id: z.number(),
  monitor_id: z.string(),
  checked_at: z.string(),
  range_start: z.string(),
  range_end: z.string(),
  requests: z.number(),
  error: z.string().nullable(),
  fields: z.string().nullable(),
});
type Linha = z.output<typeof linhaSchema>;

const ehCalendario = (l: Linha) => l.range_end > l.range_start;
/** O calendário antigo, do mesmo dia, começa semanas à frente: não conta como o da rotina. */
const daManha = (e: Entrada) => (l: Linha) => ehCalendario(l) && l.range_start === e.today;

async function linhasDeHoje(e: Entrada): Promise<Linha[]> {
  const lidas = await e.client
    .from(TABELA_DO_GOOGLE)
    .select("id, monitor_id, checked_at, range_start, range_end, requests, error, fields")
    .eq("user_id", e.monitor.user_id)
    .eq("round_date", e.today);
  return z.array(linhaSchema).parse(exigir(lidas, "Falha ao ler as buscas de hoje") ?? []);
}

/** Conta as buscas antes de saírem. null: outra checagem já está cuidando. */
async function reservarCalendario(
  e: Entrada,
  antes: Linha | undefined,
  quantas: number,
): Promise<number | null> {
  if (antes) {
    const { data, error } = await e.client
      .from(TABELA_DO_GOOGLE)
      .update({ requests: antes.requests + quantas, error: SEM_RESPOSTA, checked_at: e.now })
      .eq("id", antes.id)
      .eq("user_id", e.monitor.user_id)
      .eq("requests", antes.requests)
      .select("id");
    exigir({ data, error }, "Falha ao contar o calendário");
    return data?.length ? antes.id : null;
  }
  const { data, error } = await e.client
    .from(TABELA_DO_GOOGLE)
    .insert({
      user_id: e.monitor.user_id,
      monitor_id: e.monitor.id,
      round_date: e.today,
      checked_at: e.now,
      range_start: e.today,
      range_end: fimDaRotina(e.today),
      requests: quantas,
      error: SEM_RESPOSTA,
    })
    .select("id")
    .single();
  if (error?.code === "23505") return null;
  exigir({ data, error }, "Falha ao contar o calendário");
  return z.object({ id: z.number() }).parse(data).id;
}

const erroDaLeitura = (l: LeituraDoCalendario): string | null =>
  l.tipo === "erro"
    ? l.mensagem
    : l.tipo === "formato"
      ? "formato inesperado"
      : l.precos.length
        ? null
        : SEM_PRECO;

/** O menor preço de cada data entre os horários dela, com o filtro que o trouxe. */
function juntar(
  e: Entrada,
  pedidos: PedidoDaRotina[],
  lidos: LeituraDoCalendario[],
): Map<string, { cents: number; filtro: string }> {
  const precos = new Map<string, { cents: number; filtro: string }>();
  lidos.forEach((lido, i) => {
    if (lido.tipo !== "ok") return;
    const filtro = filtroDaBusca(pedidos[i].horas, e.monitor);
    for (const { date, priceCents } of lido.precos) {
      if (!pedidos[i].datas.has(date)) continue;
      const antes = precos.get(date);
      if (!antes || priceCents < antes.cents) precos.set(date, { cents: priceCents, filtro });
    }
  });
  return precos;
}

async function buscarCalendarios(
  e: Entrada,
  linhaId: number,
  pedidos: PedidoDaRotina[],
  f: FetchLike,
): Promise<{ precos: Map<string, number>; erro: string | null }> {
  const m = e.monitor;
  const lidos = await Promise.all(
    pedidos.map((p) =>
      buscarCalendario(
        {
          origin: m.origin,
          destination: m.destination,
          inicio: e.today,
          fim: fimDaRotina(e.today),
          directOnly: !m.allow_connections,
          horarios: p.horas,
          companhias: companhiasDe(m),
        },
        e.key,
        f,
      ),
    ),
  );
  // Um horário sem voo nenhum não é falha, se o outro trouxe preço.
  const algumPreco = lidos.some((l) => l.tipo === "ok" && l.precos.length > 0);
  const erros = lidos
    .map(erroDaLeitura)
    .filter((x) => x !== null && !(algumPreco && x === SEM_PRECO));
  const erro = erros.includes(CHAVE_RECUSADA) ? CHAVE_RECUSADA : (erros[0] ?? null);
  const achados = juntar(e, pedidos, lidos);
  const interesse = new Set(pedidos.flatMap((p) => [...p.datas]));
  await guardarNoHorario(
    e.client,
    { userId: m.user_id, origin: m.origin, destination: m.destination, hoje: e.today },
    [...achados].map(([date, a]) => ({ date, ...a })),
    e.now,
  );
  exigir(
    await e.client
      .from(TABELA_DO_GOOGLE)
      .update({
        error: erro?.slice(0, 200) ?? null,
        dates_returned: lidos.reduce((n, l) => n + (l.tipo === "ok" ? l.devolvidas : 0), 0),
        dates_priced: achados.size,
        dates_refused: lidos.reduce((n, l) => n + (l.tipo === "ok" ? l.recusadas : 0), 0),
        interest_dates: interesse.size,
        interest_priced: achados.size,
        first_date: [...achados.keys()].sort()[0] ?? null,
        last_date: [...achados.keys()].sort().at(-1) ?? null,
        fields: `rotina; horarios=${pedidos.map((p) => p.horas).join(" ")}`,
      })
      .eq("id", linhaId)
      .eq("user_id", m.user_id),
    "Falha ao anotar o calendário",
  );
  if (erro && erro !== CHAVE_RECUSADA)
    await registrarFalha(
      ORIGEM_DA_FALHA,
      `calendário da rotina: ${erros.length} de ${lidos.length} buscas sem preço (${erro})`,
    );
  return { precos: new Map([...achados].map(([d, a]) => [d, a.cents])), erro };
}

/** Os preços do calendário que já veio hoje. */
async function precosGuardados(e: Entrada, pedidos: PedidoDaRotina[]) {
  const lidas = await e.client
    .from("google_do_dia")
    .select("flight_date, no_horario")
    .eq("user_id", e.monitor.user_id)
    .eq("origin", e.monitor.origin)
    .eq("destination", e.monitor.destination)
    .eq("visto_em", e.today)
    .not("no_horario", "is", null);
  const filtros = new Set(pedidos.map((p) => filtroDaBusca(p.horas, e.monitor)));
  return new Map(
    z
      .array(z.object({ flight_date: z.string(), no_horario: noHorarioSchema }))
      .parse(exigir(lidas, "Falha ao ler os preços de hoje") ?? [])
      .filter((l) => filtros.has(l.no_horario.filtro))
      .map((l) => [l.flight_date, l.no_horario.centavos]),
  );
}

/** O dia da última busca por data que deu certo, por data, neste sentido. */
async function buscadasEm(e: Entrada): Promise<Map<string, string>> {
  const doSentido = monitoresDaRotina(e.rotina)
    .filter((m) => m.origin === e.monitor.origin && m.destination === e.monitor.destination)
    .map((m) => m.id);
  const lidas = await e.client
    .from(TABELA_DO_GOOGLE)
    .select("range_start, range_end, round_date, fields")
    .eq("user_id", e.monitor.user_id)
    .in("monitor_id", doSentido)
    .gte("range_start", e.today)
    .gt("requests", 0)
    .is("error", null)
    .order("round_date")
    .limit(1000);
  return new Map(
    (exigir(lidas, "Falha ao ler as datas já buscadas") ?? [])
      .filter((l) => l.range_start === l.range_end)
      .map((l) => [l.range_start, l.round_date]),
  );
}

/** Quantas buscas por data este monitor pode fazer agora, deixando a parte dos outros. */
function vagasDeAgora(e: Entrada, hoje: Linha[], cabem: number): number {
  const daRotina = new Set(monitoresDaRotina(e.rotina).map((m) => m.id));
  const feitas = hoje.filter(
    (l) => daRotina.has(l.monitor_id) && !ehCalendario(l) && lerMarca(l.fields).porData,
  ).length;
  const rodaram = new Set(hoje.filter(daManha(e)).map((l) => l.monitor_id));
  const esperam = [...daRotina].filter((id) => id !== e.monitor.id && !rodaram.has(id)).length;
  // Quem ainda não rodou hoje gasta até dois calendários.
  const doDia = voosQueCabem(cabem + feitas - 2 * esperam, e.today);
  return Math.ceil(Math.max(0, doDia - feitas) / (esperam + 1));
}

/** Grava e conta as buscas por data antes de saírem. */
async function reservarDatas(
  e: Entrada,
  escolhidas: { target: Target; calCents: number | null }[],
  hoje: Linha[],
): Promise<DataEscolhida[]> {
  if (!escolhidas.length) return [];
  const gravadas = await e.client
    .from(TABELA_DO_GOOGLE)
    .upsert(
      escolhidas.map(({ target, calCents }) => ({
        user_id: e.monitor.user_id,
        monitor_id: e.monitor.id,
        round_date: e.today,
        checked_at: e.now,
        range_start: target.date,
        range_end: target.date,
        requests: 1,
        error: SEM_RESPOSTA,
        fields: marcaDaBusca(calCents),
      })),
      { onConflict: "monitor_id,round_date,range_start", ignoreDuplicates: true },
    )
    .select("id, range_start");
  const ids = new Map(
    (exigir(gravadas, "Falha ao contar as buscas por data") ?? []).map((l) => [
      l.range_start as string,
      l.id as number,
    ]),
  );
  // Já buscada hoje: só quem pediu na hora busca de novo; senão, o preço volta sem gastar.
  if (e.pedidas)
    for (const { target } of escolhidas) {
      const antes = hoje.find(
        (l) => l.monitor_id === e.monitor.id && !ehCalendario(l) && l.range_start === target.date,
      );
      if (!antes || ids.has(target.date)) continue;
      const denovo = await e.client
        .from(TABELA_DO_GOOGLE)
        .update({ requests: antes.requests + 1, error: SEM_RESPOSTA, checked_at: e.now })
        .eq("id", antes.id)
        .eq("user_id", e.monitor.user_id)
        .eq("requests", antes.requests)
        .select("id");
      if (exigir(denovo, "Falha ao contar a busca pedida")?.length) ids.set(target.date, antes.id);
    }
  return escolhidas.flatMap(({ target, calCents }) => {
    const linhaId = ids.get(target.date);
    return linhaId === undefined ? [] : [{ linhaId, target, calCents, perto: false }];
  });
}

const naoRespondeu = (motivo: string) =>
  motivo === CHAVE_RECUSADA
    ? "O Google recusou a chave. Confira em Ajustes → Chaves."
    : motivo === COTA_DO_MES
      ? "As buscas do mês no Google acabaram."
      : `O Google não respondeu: ${motivo}`.slice(0, 500);

async function manha(e: Entrada, f: FetchLike, relogio: () => number): Promise<ManhaDaRotina> {
  const inicio = relogio();
  const m = e.monitor;
  const daRegra = alvosBuscaveis(m, e);
  const aMais = e.diasDeFeriado ?? [];
  const pedidos = pedidosDaRotina(daRegra, aMais);
  const hoje = await linhasDeHoje(e);
  const antes = hoje.find((l) => l.monitor_id === m.id && daManha(e)(l));
  // Deu certo, está em andamento ou já teve a segunda chance: o calendário de hoje é esse.
  const feito =
    antes &&
    (antes.error === null ||
      antes.requests >= 2 * pedidos.length ||
      Date.parse(e.now) - Date.parse(antes.checked_at) < AINDA_BUSCANDO_MS);

  const cota = await buscasQueCabem(e.client, m.user_id, e.key, e.now, f);
  const cabem = cota.ok ? cota.cabem : 0;
  const parado = cota.ok
    ? cabem < 1
      ? COTA_DO_MES
      : null
    : cota.motivo === "chave-recusada"
      ? CHAVE_RECUSADA
      : "saldo desconhecido";
  if (parado === "saldo desconhecido")
    await registrarFalha(ORIGEM_DA_FALHA, "a SerpApi não informou o saldo");

  let precos = new Map<string, number>();
  let erro: string | null = null;
  let gastas = 0;
  if (feito || !pedidos.length) {
    precos = await precosGuardados(e, pedidos);
    erro = antes?.error ?? null;
  } else if (parado || cabem < pedidos.length) {
    erro = parado ?? COTA_DO_MES;
    if (!antes) await anotarPulo(e, erro);
  } else {
    const linhaId = await reservarCalendario(e, antes, pedidos.length);
    if (linhaId === null) return { datas: [], motivo: null, precos, erro: null };
    gastas = pedidos.length;
    ({ precos, erro } = await buscarCalendarios(e, linhaId, pedidos, f));
  }

  const resposta = { precos, erro: erro && naoRespondeu(erro) };
  if (parado || erro === CHAVE_RECUSADA) return { ...resposta, datas: [], motivo: parado ?? erro };
  if (relogio() - inicio > PRAZO_DOS_VOOS_MS)
    return { ...resposta, datas: [], motivo: "sem tempo" };

  const alvos = new Map([...aMais, ...daRegra].map((t) => [t.date, t]));
  const compradas = datasResolvidas(m.rule, [...alvos.keys()], e.voosNoTrecho ?? [], e.holidays);
  const cobertas = new Set(pedidos.flatMap((p) => [...p.datas]));
  const candidatas = [...alvos.values()]
    .filter((t) => !compradas.has(t.date) && !e.semViagem?.has(t.date))
    // Sem preço no calendário, a data está sem voo; a que ele não olhou ainda pode ter.
    .filter((t) => precos.has(t.date) || !cobertas.has(t.date))
    .map((t) => ({ date: t.date, cents: precos.get(t.date) ?? null }));
  const sobram = cabem - gastas;
  const escolhidas = e.pedidas
    ? e.pedidas
        .filter((d) => alvos.has(d))
        .slice(0, Math.max(0, sobram))
        .map((date) => ({ date, cents: precos.get(date) ?? null }))
    : antes && feito
      ? []
      : datasParaVerOVoo(
          candidatas,
          await buscadasEm(e),
          nearThreshold(m),
          vagasDeAgora(e, hoje, sobram),
          e.today,
        );
  const datas = await reservarDatas(
    e,
    escolhidas.flatMap(({ date, cents }) => {
      const target = alvos.get(date);
      return target ? [{ target, calCents: cents }] : [];
    }),
    hoje,
  );
  return { ...resposta, datas, motivo: null };
}

/** Rodada pulada: fica anotada, sem gastar busca, para a tela dizer que o Google parou. */
async function anotarPulo(e: Entrada, motivo: string) {
  const { error } = await e.client.from(TABELA_DO_GOOGLE).insert({
    user_id: e.monitor.user_id,
    monitor_id: e.monitor.id,
    round_date: e.today,
    checked_at: e.now,
    range_start: e.today,
    range_end: fimDaRotina(e.today),
    requests: 0,
    error: motivo,
  });
  if (error && error.code !== "23505") exigir({ data: null, error }, "Falha ao anotar o Google");
}

/** Nunca lança: se algo falhar, registra e fica o preço de antes, com a data dele. */
export async function manhaDaRotina(
  e: Entrada,
  f: FetchLike = fetch,
  relogio: () => number = Date.now,
): Promise<ManhaDaRotina> {
  try {
    return await manha(e, f, relogio);
  } catch (erro) {
    await registrarFalha("precos:rotina-no-google", erro);
    const motivo = "falha na rodada do Google";
    return { datas: [], motivo, precos: new Map(), erro: naoRespondeu(motivo) };
  }
}
