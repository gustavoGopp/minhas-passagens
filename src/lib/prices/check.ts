import type { HolidayEvent } from "@/lib/holidays/types";
import {
  dentroDoTeto,
  evaluateAlerts,
  nearHolidayDates,
  type HistoryPoint,
  type AvisoDeOutroMonitor,
  type PriceAlertItem,
  type UltimoAviso,
} from "./alerts";
import { cheapestPerDate, filterOffers } from "./filter";
import { CHAVE_RECUSADA } from "./google-parado";
import { MAX_TARGET_DATES } from "./hybrid";
import {
  ProviderAuthError,
  type FetchLike,
  type OpiniaoDoGoogle,
  type PriceProvider,
  type SearchResult,
} from "./providers";
import { datasResolvidas, type VooNoTrecho } from "./resolvidas";
import { expandRule, inWindows } from "./rule";
import type { MonitorConfig, Offer, Target } from "./types";

export interface ObservationRow {
  flight_date: string;
  departs_local: string;
  airline: string;
  flight_number: string | null;
  price_cents: number;
  currency: string;
  transfers: number;
  duration_min: number | null;
  found_at: string | null;
  near_holiday: boolean;
  /** Link da oferta devolvido pela fonte (null: a tela usa a busca do Google Flights). */
  booking_url: string | null;
  /** De onde veio o preço desta data: o provedor do monitor ou o Google (serpapi). */
  provider: string;
  /** Quando o Google mostrou, se foi numa busca de antes; sem isto, agora. */
  observed_at?: string;
}

export interface CheckSummary {
  provider: string;
  target_dates: number;
  /** Datas com alguma oferta do provedor (antes dos filtros) — mede a cobertura. */
  dates_with_data: number;
  /** Datas com oferta dentro da janela de horário (ignorando companhia/conexão). */
  dates_in_window: number;
  /** Datas com oferta que passou em todos os filtros. */
  dates_matched: number;
  requests: number;
  failed: number;
  min_price_cents: number | null;
  /** O menor preço caiu numa data perto de feriado (fica fora da média de 30 dias). */
  min_near_holiday: boolean;
  /** Motivo de não buscar no Google (ex.: cota do mês). */
  near_skipped: string | null;
}

/** O que a busca por data do Google deu em cada data escolhida. */
export interface DataDoGoogle {
  date: string;
  /** O Google devolveu algum voo na data: as ofertas dele substituem as da outra fonte. */
  respondeu: boolean;
  falhou: boolean;
  /** Menor preço do Google que passou nos filtros do monitor (centavos). */
  menorCents: number | null;
}

export interface CheckResult {
  targets: Target[];
  observations: ObservationRow[];
  summary: CheckSummary;
  alerts: PriceAlertItem[];
  /** Uma entrada por data escolhida para a busca por data; null sem Google na checagem. */
  google: DataDoGoogle[] | null;
  /** As ofertas do Google nas datas em que ele respondeu, antes dos filtros do monitor. */
  ofertasDoGoogle: Offer[];
  /** A faixa típica e o nível que o Google informou, por data. */
  opinioesDoGoogle?: Map<string, OpiniaoDoGoogle>;
}

/** O que um monitor conhece antes de avaliar ofertas novas. */
export interface Contexto {
  now: string;
  holidays: HolidayEvent[];
  history: HistoryPoint[];
  lastAlerted: Map<string, UltimoAviso>;
  /** Avisos dos outros monitores da pessoa na mesma rota (o mesmo voo avisa uma vez só). */
  outros?: AvisoDeOutroMonitor[];
  /** Voos que a pessoa já tem neste trecho: o preço dessas datas não vira aviso. */
  voosNoTrecho?: VooNoTrecho[];
  /** Dias que a pessoa não cobra ("Não viajo", semana comprada): sem aviso de preço. */
  semViagem?: Set<string>;
  /** Dias a mais que um feriado colado abre na rotina: buscados junto com os da regra. */
  diasDeFeriado?: Target[];
  /** Voo de que a rotina já cuida nesta rota: só o preço do Google vira aviso. */
  soGoogle?: (oferta: Offer) => boolean;
}

/**
 * Passa as ofertas pelos filtros de um monitor: o que vira preço visto e o que vira aviso.
 * `providerDe` diz de que fonte veio o preço de cada data.
 */
export function avaliarOfertas(
  m: MonitorConfig,
  targets: Target[],
  offers: Offer[],
  ctx: Contexto,
  providerDe: (date: string) => string,
) {
  const matched = filterOffers(
    offers.filter((o) => o.currency === "BRL"),
    m,
    targets,
  );
  const perDate = cheapestPerDate(matched);
  const nearHoliday = nearHolidayDates(
    targets.map((t) => t.date),
    ctx.holidays,
  );
  const observations: ObservationRow[] = [...perDate.values()].flat().map((o) => ({
    flight_date: o.date,
    departs_local: `${o.date}T${o.time}`,
    airline: o.airline,
    flight_number: o.flightNumber,
    price_cents: o.priceCents,
    currency: o.currency,
    transfers: o.transfers,
    duration_min: o.durationMin,
    found_at: o.foundAt,
    near_holiday: nearHoliday.has(o.date),
    booking_url: o.bookingUrl ?? null,
    provider: providerDe(o.date),
    ...(o.vistoEm && { observed_at: o.vistoEm }),
  }));
  const best = new Map<string, Offer>([...perDate].map(([d, list]) => [d, list[0]]));
  const compradas = datasResolvidas(
    m.rule,
    targets.map((t) => t.date),
    ctx.voosNoTrecho ?? [],
    ctx.holidays,
  );
  const alerts = evaluateAlerts({
    monitor: m,
    best: new Map([...best].filter(([d]) => !compradas.has(d) && !ctx.semViagem?.has(d))),
    history: ctx.history,
    lastAlerted: ctx.lastAlerted,
    outros: ctx.outros,
    now: ctx.now,
  })
    .filter((a) => dentroDoTeto(a.offer.priceCents, m))
    .filter((a) => !ctx.soGoogle?.(a.offer) || providerDe(a.date) === "serpapi");
  return { observations, best, alerts, nearHoliday };
}

/**
 * Erro da checagem inteira: a fonte do monitor falhou em todas as datas e o Google também
 * não trouxe nada. Se o Google respondeu, há preço para mostrar (issue 131).
 */
export function erroDaChecagemInteira(r: Pick<CheckResult, "summary" | "google">): string | null {
  const { failed, requests } = r.summary;
  if (!failed || failed !== requests || r.google?.some((g) => g.respondeu)) return null;
  return "Todas as consultas falharam.";
}

/** As buscas por data do Google (regra de 04/12): datas já escolhidas, dentro da cota. */
export interface BuscasDoGoogle {
  provider: PriceProvider;
  apiKey: string;
  targets: Target[];
  /** Rede com espera curta, para não estourar o tempo do agendador. */
  fetchImpl?: FetchLike;
}

/**
 * Faz as buscas por data, todas ao mesmo tempo (uma leva só, para caber no tempo do
 * agendador). Só vale oferta com a data pedida. Nunca lança: a falha vira motivo e a
 * checagem normal segue.
 */
async function buscarNoGoogle(
  g: BuscasDoGoogle,
  query: (dates: string[]) => Parameters<PriceProvider["search"]>[0],
  fetchImpl?: FetchLike,
): Promise<{ extra: SearchResult | null; motivo: string | null }> {
  try {
    const partes = await Promise.all(
      g.targets.map(async ({ date }) => {
        const r = await g.provider.search(query([date]), g.apiKey, g.fetchImpl ?? fetchImpl);
        const offers = r.offers.filter((o) => o.date === date);
        // Sem busca nova (requests 0), a data já foi respondida hoje, mesmo sem voo que sirva.
        const jaRespondida = r.requests === 0 && r.datesWithData.includes(date);
        const respondeu = offers.length > 0 || jaRespondida;
        const opiniao = r.opinioes?.get(date);
        return { date, offers, respondeu, falhou: r.failedDates.includes(date), opiniao };
      }),
    );
    return {
      extra: {
        offers: partes.flatMap((p) => p.offers),
        requests: partes.length,
        failedDates: partes.filter((p) => p.falhou).map((p) => p.date),
        datesWithData: partes.filter((p) => p.respondeu).map((p) => p.date),
        opinioes: new Map(partes.flatMap((p) => (p.opiniao ? [[p.date, p.opiniao] as const] : []))),
      },
      motivo: null,
    };
  } catch (e) {
    return {
      extra: null,
      motivo: e instanceof ProviderAuthError ? CHAVE_RECUSADA : "falha na consulta",
    };
  }
}

/** As datas da regra com as do feriado; na mesma data, valem os horários das duas. */
function juntarDatas(daRegra: Target[], aMais: Target[]): Target[] {
  const porData = new Map(daRegra.map((t) => [t.date, t]));
  for (const t of aMais)
    porData.set(t.date, {
      date: t.date,
      windows: [...(porData.get(t.date)?.windows ?? []), ...t.windows],
    });
  return [...porData.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Uma checagem completa de um monitor, sem banco: expande a regra, consulta o
 * provedor, filtra, marca feriados e avalia os avisos contra o histórico.
 */
export async function runCheck(
  input: Contexto & {
    monitor: MonitorConfig;
    provider: PriceProvider;
    apiKey: string;
    originTimeZone: string;
    today: string;
    fetchImpl?: FetchLike;
    /** Datas que ganham busca por data no Google nesta checagem (podem passar do horizonte). */
    google?: BuscasDoGoogle | null;
    googleSkipped?: string | null;
    /** Na rotina: o preço do calendário do Google em cada data, já nos horários da pessoa. */
    calendario?: Map<string, number>;
  },
): Promise<CheckResult> {
  const m = input.monitor;
  const doMonitor = juntarDatas(
    expandRule(m.rule, {
      today: input.today,
      horizonWeeks: m.horizon_weeks,
      holidays: input.holidays,
    }),
    input.diasDeFeriado ?? [],
  ).slice(0, MAX_TARGET_DATES);
  const query = (dates: string[]) => ({
    origin: m.origin,
    destination: m.destination,
    dates,
    directOnly: !m.allow_connections,
    originTimeZone: input.originTimeZone,
  });
  const main = await input.provider.search(
    query(doMonitor.map((t) => t.date)),
    input.apiKey,
    input.fetchImpl,
  );

  // Datas do Google além do horizonte do monitor entram como datas-alvo desta checagem.
  const escolhidas = input.google?.targets ?? [];
  const jaTem = new Set(doMonitor.map((t) => t.date));
  const targets = [...doMonitor, ...escolhidas.filter((t) => !jaTem.has(t.date))].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  let nearSkipped = input.googleSkipped ?? null;
  let extra: SearchResult | null = null;
  if (input.google && escolhidas.length) {
    const feito = await buscarNoGoogle(input.google, query, input.fetchImpl);
    extra = feito.extra;
    nearSkipped = feito.motivo ?? nearSkipped;
  }
  // Na data em que o Google devolveu voo, só valem as ofertas dele (não se misturam).
  const pedidas = new Set(escolhidas.map((t) => t.date));
  const doGoogle = new Set((extra?.datesWithData ?? []).filter((d) => pedidas.has(d)));
  const result: SearchResult = {
    offers: [
      ...main.offers.filter((o) => !doGoogle.has(o.date)),
      ...(extra?.offers ?? []).filter((o) => doGoogle.has(o.date)),
    ],
    requests: main.requests,
    failedDates: main.failedDates,
    datesWithData: [...new Set([...main.datesWithData, ...doGoogle])],
  };

  const { observations, best, alerts, nearHoliday } = avaliarOfertas(
    m,
    targets,
    result.offers,
    input,
    (date) => (doGoogle.has(date) && input.google ? input.google.provider.id : input.provider.id),
  );

  const windowsByDate = new Map(targets.map((t) => [t.date, t.windows]));
  const inWindowDates = new Set(
    result.offers
      .filter(
        (o) =>
          o.origin === m.origin &&
          o.destination === m.destination &&
          inWindows(o.time, windowsByDate.get(o.date) ?? []),
      )
      .map((o) => o.date),
  );
  // A busca por data, que diz o voo, vale mais do que o calendário.
  const vistos = new Map(
    targets.flatMap(({ date }) => {
      const cents =
        best.get(date)?.priceCents ??
        (doGoogle.has(date) ? undefined : input.calendario?.get(date));
      return cents === undefined ? [] : [[date, cents] as const];
    }),
  );
  const [cheapest] = [...vistos].sort((a, b) => a[1] - b[1]);
  const comPreco = (datas: Iterable<string>) => new Set([...datas, ...vistos.keys()]).size;

  const falhas = new Set(extra ? extra.failedDates : escolhidas.map((t) => t.date));
  const google = input.google
    ? escolhidas.map((t) => ({
        date: t.date,
        respondeu: doGoogle.has(t.date),
        falhou: falhas.has(t.date),
        menorCents: doGoogle.has(t.date) ? (best.get(t.date)?.priceCents ?? null) : null,
      }))
    : null;

  return {
    targets,
    observations,
    alerts,
    google,
    ofertasDoGoogle: result.offers.filter((o) => doGoogle.has(o.date)),
    opinioesDoGoogle: extra?.opinioes,
    summary: {
      provider: input.provider.id,
      target_dates: targets.length,
      dates_with_data: comPreco(result.datesWithData),
      dates_in_window: comPreco(inWindowDates),
      dates_matched: vistos.size,
      requests: result.requests,
      failed: result.failedDates.length,
      min_price_cents: cheapest?.[1] ?? null,
      min_near_holiday: cheapest ? nearHoliday.has(cheapest[0]) : false,
      near_skipped: nearSkipped,
    },
  };
}
