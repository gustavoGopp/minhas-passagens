import { caminhoDaCompra } from "@/lib/comprar/link";
import { airlineName } from "@/lib/trips/airlines";
import { formatBRL } from "@/lib/trips/summary";
import { weekday } from "@/lib/holidays/dates";
import { holidaysNear, type HolidayEvent } from "@/lib/holidays";
import { ENVIO_NAO_CONFIRMADO } from "@/lib/notify/delivery";
import { buyUrlFor } from "./buy-link";
import { normalizeAirline } from "./filter";
import { avisoDeOnibus } from "./onibus-no-dia";
import type { MonitorConfig, Offer } from "./types";

export type Signal = "at_target" | "near_target" | "lowest_seen" | "below_avg30";

export const SIGNAL_LABEL: Record<Signal, string> = {
  at_target: "no alvo",
  near_target: "perto do alvo",
  lowest_seen: "menor preço já visto",
  below_avg30: "abaixo da média de 30 dias",
};

/** Ajustes dos sinais de histórico, num lugar só. */
export const ALERT_RULES = {
  /** Observações mínimas para "menor já visto" (evita alarme na 1ª checagem). */
  minHistoryForLowest: 5,
  /** Observações mínimas (fora de feriado) para usar a média de 30 dias. */
  minHistoryForAverage: 10,
  /** Quanto abaixo da média conta como sinal (10%). */
  belowAverageRatio: 0.9,
  /** Nova queda relevante para repetir o aviso da mesma data: R$ 10 ou 3%. */
  minDropCents: 1000,
  minDropRatio: 0.03,
};

export interface HistoryPoint {
  flight_date: string;
  price_cents: number;
  observed_at: string;
  near_holiday: boolean;
}

export interface PriceStats {
  min: number | null;
  avg30: number | null;
  count: number;
}

/**
 * Menor preço de cada data em cada checagem. A checagem guarda até 5 voos por data, e
 * a média dos 5 deixaria o mais barato quase sempre 10% abaixo dela (issue 117).
 */
function menorPorChecagem(history: HistoryPoint[]): HistoryPoint[] {
  const menor = new Map<string, HistoryPoint>();
  for (const h of history) {
    const k = `${h.flight_date}|${h.observed_at}|${h.near_holiday}`;
    const atual = menor.get(k);
    if (!atual || h.price_cents < atual.price_cents) menor.set(k, h);
  }
  return [...menor.values()];
}

/**
 * Mínimo de todo o histórico e média dos últimos 30 dias sem as datas perto de feriado.
 * A média usa o menor preço de cada data em cada checagem (tabela 3, aprovada em 17/12).
 */
export function historyStats(history: HistoryPoint[], nowIso: string): PriceStats {
  const since = Date.parse(nowIso) - 30 * 86_400_000;
  const min = history.length ? Math.min(...history.map((h) => h.price_cents)) : null;
  const recent = menorPorChecagem(history).filter(
    (h) => !h.near_holiday && Date.parse(h.observed_at) >= since,
  );
  const avg30 =
    recent.length >= ALERT_RULES.minHistoryForAverage
      ? Math.round(recent.reduce((s, h) => s + h.price_cents, 0) / recent.length)
      : null;
  return {
    min: history.length >= ALERT_RULES.minHistoryForLowest ? min : null,
    avg30,
    count: history.length,
  };
}

export function nearThreshold(
  m: Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">,
) {
  const margin =
    m.margin_cents != null
      ? m.margin_cents
      : m.margin_pct != null
        ? Math.round((m.target_cents * m.margin_pct) / 100)
        : 0;
  return m.target_cents + margin;
}

/**
 * O preço cabe no que o monitor promete avisar ("Avisa até")? Acima disso, "menor já visto" e
 * "abaixo da média" não geram aviso: o dono não quer saber deles (pedido de 26/12/2026).
 */
export const dentroDoTeto = (
  price: number,
  m: Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">,
) => price <= nearThreshold(m);

export function signalsFor(
  price: number,
  monitor: Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">,
  stats: PriceStats,
): Signal[] {
  const s: Signal[] = [];
  if (price <= monitor.target_cents) s.push("at_target");
  else if (price <= nearThreshold(monitor)) s.push("near_target");
  if (stats.min != null && price < stats.min) s.push("lowest_seen");
  if (stats.avg30 != null && price <= stats.avg30 * ALERT_RULES.belowAverageRatio)
    s.push("below_avg30");
  return s;
}

export interface PriceAlertItem {
  date: string;
  offer: Offer;
  signals: Signal[];
  /** false: só a fonte grátis viu, e o preço pode já não existir. */
  confirmado?: boolean;
}

/** O último aviso de uma data que conta como avisado. */
export interface UltimoAviso {
  price_cents: number;
  /** O aviso era "no alvo". */
  noAlvo: boolean;
  /** Quando foi criado. */
  em: string;
}

export interface AvisoGravado {
  flight_date: string;
  price_cents: number;
  signals: string[];
  created_at: string;
  sent_at: string | null;
  channels: string[];
  last_error?: string | null;
}

type Entrega = Pick<AvisoGravado, "sent_at" | "channels" | "last_error">;

/**
 * Encerrado sem canal: pode ter saído quando ficou "enviando" até esgotar as tentativas
 * (revisão do PR 166). Nesse caso conta como avisado, para não sair de novo.
 */
const naoConfirmado = (a: Entrega) =>
  a.sent_at != null &&
  a.channels.length === 0 &&
  (a.last_error ?? "").startsWith(ENVIO_NAO_CONFIRMADO);

/** Encerrado sem chegar: sem canal, falha em todas as tentativas, ou data que passou. */
const naoEntregue = (a: Entrega) =>
  a.sent_at != null && a.channels.length === 0 && !naoConfirmado(a);

/** Como a tela mostra o aviso. */
export function situacaoDoAviso(a: Entrega) {
  if (a.sent_at == null) return "Na fila";
  if (naoConfirmado(a)) return "Envio não confirmado";
  return naoEntregue(a) ? "Não entregue" : "Enviado";
}

/**
 * Último aviso de cada data, a partir dos avisos do mais novo para o mais antigo. Aviso que
 * não chegou não conta (tabela 4, linha 6); o que ainda está na fila conta.
 */
export function ultimosAvisos(rows: AvisoGravado[]): Map<string, UltimoAviso> {
  const out = new Map<string, UltimoAviso>();
  for (const a of rows) {
    if (out.has(a.flight_date) || naoEntregue(a)) continue;
    out.set(a.flight_date, {
      price_cents: a.price_cents,
      noAlvo: a.signals.includes("at_target"),
      em: a.created_at,
    });
  }
  return out;
}

/** Aviso de outro monitor da mesma pessoa, na mesma rota (tabela 2, issue 129). */
export interface AvisoDeOutroMonitor extends AvisoGravado {
  departs_local: string;
  airline: string;
}

/**
 * O último aviso do mesmo voo (mesma rota, horário de partida e companhia). "No alvo" do
 * outro só vale como no alvo deste se aquele preço também cabia no alvo deste.
 */
function avisoDoMesmoVoo(
  outros: AvisoDeOutroMonitor[],
  date: string,
  offer: Offer,
  alvo: number,
): UltimoAviso | undefined {
  const doVoo = outros
    .filter(
      (a) =>
        a.flight_date === date &&
        a.departs_local === `${date}T${offer.time}` &&
        normalizeAirline(a.airline) === normalizeAirline(offer.airline),
    )
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const ultimo = ultimosAvisos(doVoo).get(date);
  return ultimo && { ...ultimo, noAlvo: ultimo.noAlvo && ultimo.price_cents <= alvo };
}

/** Depois do aviso `last`, este preço ainda é novidade? (regra em `evaluateAlerts`) */
function temNovidade(
  last: UltimoAviso,
  date: string,
  offer: Offer,
  noAlvo: boolean,
  faixa: number,
  porChecagem: HistoryPoint[],
): boolean {
  if (noAlvo && !last.noAlvo) return true;
  const voltou =
    last.price_cents <= faixa &&
    offer.priceCents <= faixa &&
    porChecagem.some(
      (h) =>
        h.flight_date === date &&
        Date.parse(h.observed_at) > Date.parse(last.em) &&
        h.price_cents > faixa,
    );
  if (voltou) return true;
  const drop = Math.max(
    ALERT_RULES.minDropCents,
    Math.round(last.price_cents * ALERT_RULES.minDropRatio),
  );
  return offer.priceCents <= last.price_cents - drop;
}

/**
 * Datas que merecem aviso nesta checagem: algum sinal e, se a data já foi avisada, um
 * motivo novo (tabela 4, aprovada em 17/12):
 * - passou de "perto do alvo" para "no alvo";
 * - o último aviso era da faixa de aviso (até "perto do alvo"), depois dele a data saiu
 *   da faixa, e o preço de agora está de novo nela;
 * - ou uma nova queda de R$ 10 ou 3% em relação ao último preço avisado.
 * A mesma regra vale contra o aviso que outro monitor da pessoa já deu do MESMO voo:
 * sem motivo novo, um aviso só (tabela 2, aprovada em 23/12/2026).
 */
export function evaluateAlerts(input: {
  monitor: Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">;
  best: Map<string, Offer>;
  history: HistoryPoint[];
  lastAlerted: Map<string, UltimoAviso>;
  outros?: AvisoDeOutroMonitor[];
  now: string;
}): PriceAlertItem[] {
  const stats = historyStats(input.history, input.now);
  const faixa = nearThreshold(input.monitor);
  const porChecagem = menorPorChecagem(input.history);
  const items: PriceAlertItem[] = [];
  for (const [date, offer] of [...input.best.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const signals = signalsFor(offer.priceCents, input.monitor, stats);
    if (!signals.length) continue;
    const noAlvo = signals.includes("at_target");
    // Aviso deste monitor acima do teto (saíam até 26/12) não cala o primeiro dentro dele.
    const ultimo = input.lastAlerted.get(date);
    const entrouNoTeto =
      ultimo && ultimo.price_cents > faixa && dentroDoTeto(offer.priceCents, input.monitor);
    const anteriores = [
      entrouNoTeto ? undefined : ultimo,
      avisoDoMesmoVoo(input.outros ?? [], date, offer, input.monitor.target_cents),
    ].filter((a) => a !== undefined);
    if (!anteriores.every((a) => temNovidade(a, date, offer, noAlvo, faixa, porChecagem))) continue;
    items.push({ date, offer, signals });
  }
  return items;
}

const WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function formatFlightDate(date: string, time?: string): string {
  return `${WD[weekday(date)]}, ${date.slice(8, 10)}/${date.slice(5, 7)}${time ? ` ${time}` : ""}`;
}

/** Um aviso por monitor por checagem, com até 5 datas. */
export function alertMessage(
  /** `conexoes`: aceita voo com conexão, que um número de voo só não identifica. */
  monitor: { id: string; origin: string; destination: string; conexoes?: boolean },
  items: PriceAlertItem[],
  /** Datas em que a pessoa já tem ônibus nesta rota (`datasComOnibus`). */
  onibus: ReadonlySet<string> = new Set(),
): { title: string; body: string; path: string; buyUrl: string; buyPath?: string } {
  const best = items.reduce((a, b) => (b.offer.priceCents < a.offer.priceCents ? b : a));
  const title = `Preço ${monitor.origin} → ${monitor.destination}: ${formatBRL(best.offer.priceCents)} (${SIGNAL_LABEL[best.signals[0]]})`;
  const lines = items.slice(0, 5).map((i) => {
    const o = i.offer;
    const flight = [airlineName(normalizeAirline(o.airline)), o.flightNumber]
      .filter(Boolean)
      .join(" ");
    const troca = onibus.has(i.date) ? ` · ${avisoDeOnibus(i.signals.includes("at_target"))}` : "";
    const fonte = i.confirmado === false ? " · não confirmado no Google" : "";
    return `${formatFlightDate(i.date, o.time)} · ${flight} · ${formatBRL(o.priceCents)} · ${i.signals.map((s) => SIGNAL_LABEL[s]).join(", ")}${fonte}${troca}`;
  });
  if (items.length > 5) lines.push(`+${items.length - 5} datas`);
  // Link da melhor oferta: o da fonte ou, sem ele, a busca do Google Flights.
  const buyUrl = buyUrlFor({
    bookingUrl: best.offer.bookingUrl,
    origin: monitor.origin,
    destination: monitor.destination,
    date: best.date,
  });
  const { date, offer } = best;
  const buyPath = monitor.conexoes
    ? null
    : caminhoDaCompra({
        origin: monitor.origin,
        destination: monitor.destination,
        date,
        time: offer.time,
        airline: offer.airline,
        flightNumber: offer.flightNumber,
        cents: offer.priceCents,
        monitorId: monitor.id,
      });
  const path = `/app/trecho/${monitor.id}`;
  return { title, body: lines.join("\n"), path, buyUrl, ...(buyPath ? { buyPath } : {}) };
}

/** Os preços que um monitor tem para avisar. */
export interface PrecosDoMonitor {
  /** `daRotina`: monitor da ida ou da volta de toda semana, em que "Não viajo" tem efeito. */
  rota: { id: string; origin: string; destination: string; conexoes?: boolean; daRotina: boolean };
  items: PriceAlertItem[];
}

/**
 * A mensagem de preço da pessoa. De um monitor só, a de sempre; de vários, uma só, do mais
 * barato para o mais caro, com o botão Comprar no mais barato.
 */
export function avisoDosPrecos(
  precos: PrecosDoMonitor[],
  onibusDe: (rota: PrecosDoMonitor["rota"]) => ReadonlySet<string> = () => new Set(),
) {
  const menor = (p: PrecosDoMonitor) => Math.min(...p.items.map((i) => i.offer.priceCents));
  const [primeiro, ...outros] = [...precos]
    .sort((a, b) => menor(a) - menor(b))
    .map((p) => ({ ...p, menor: menor(p), msg: alertMessage(p.rota, p.items, onibusDe(p.rota)) }));
  if (!outros.length) {
    const { rota, items, msg, menor: barato } = primeiro;
    // O mesmo voo do botão Comprar.
    const voo = items.find((i) => i.offer.priceCents === barato) ?? items[0];
    const semana = `/app/viagens?dia=${voo.date}`;
    return {
      ...msg,
      botoes: rota.daRotina ? [{ rotulo: "Não viajo", href: semana }] : [],
    };
  }
  const todos = [primeiro, ...outros];
  const quantos = todos.reduce((n, p) => n + p.items.length, 0);
  return {
    ...primeiro.msg,
    title: `${quantos} preços no seu teto, a partir de ${formatBRL(primeiro.menor)}`,
    body: todos.map((p) => `${p.rota.origin} → ${p.rota.destination}\n${p.msg.body}`).join("\n"),
    path: "/app/viagens",
    botoes: [{ rotulo: "Ver todos", href: "/app/viagens" }],
  };
}

/** Datas a até `days` dias de um feriado (via holidaysNear); ficam fora da média. */
export function nearHolidayDates(dates: string[], holidays: HolidayEvent[], days = 2): Set<string> {
  return new Set(dates.filter((d) => holidaysNear(holidays, d, days).length > 0));
}
