import { airportTimeZone } from "@/lib/airports";
import { checkinReminderTimes, checkinRule, checkinState } from "@/lib/trips/checkin";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { alertasDaPessoa } from "@/lib/semanas/repetidas";
import type { Rotina } from "@/lib/semanas/semanas";
import { activeFlights, type CreditRow, type TripAlert } from "@/lib/trips/rules";
import { formatInZone } from "@/lib/trips/time";
import { quandoAvisar } from "./quando";

/** O próximo passo, num botão do aviso. */
export interface Botao {
  rotulo: string;
  /** Tela do app ("/app/…") ou endereço de fora ("https://…"). */
  href: string;
}

export interface NotifyEvent {
  key: string;
  title: string;
  body: string;
  /** Caminho no app para abrir ao tocar no aviso. */
  path: string;
  /** Ignora a janela silenciosa (lembrete de check-in de 24h). */
  urgent: boolean;
  /** O próximo passo. O celular mostra dois botões, contando o de comprar. */
  botoes?: Botao[];
  /** Link externo da oferta ("Comprar"), nos avisos de preço. */
  buyUrl?: string;
  /** A tela do app que abre a compra daquele voo; quando existe, vale no lugar de `buyUrl`. */
  buyPath?: string;
  /** Quando o aviso deixa de servir: não espera a manhã se acabar antes dela. */
  expira?: string;
  /** Outras chaves do mesmo recado: se uma já foi enviada, este não sai. */
  jaDito?: string[];
  /** Chaves de `alert:` que este aviso já diz. */
  cobre?: string[];
}

/** O link da oferta no aviso: a tela do app que abre o voo exato ou, sem ela, o de fora. */
export function linkDaCompra(
  e: Pick<NotifyEvent, "buyUrl" | "buyPath">,
  appUrl: string | null | undefined,
): string | undefined {
  return e.buyPath && appUrl ? `${appUrl}${e.buyPath}` : e.buyUrl;
}

/** Todos os botões do aviso, o de comprar primeiro, com o endereço do app nos de dentro. */
export function botoesDoAviso(
  e: Pick<NotifyEvent, "buyUrl" | "buyPath" | "botoes">,
  appUrl: string | null | undefined,
): Botao[] {
  const comprar = linkDaCompra(e, appUrl);
  return [
    ...(comprar ? [{ rotulo: "Comprar", href: comprar }] : []),
    ...(e.botoes ?? []).map((b) =>
      b.href.startsWith("/") ? { ...b, href: `${appUrl ?? ""}${b.href}` } : b,
    ),
  ];
}

/** O serviço de push recusa mensagem acima de uns 4.000 bytes, já com os botões. */
const BYTES_NO_CELULAR = 2_500;

/** O corpo que cabe no celular; o que passar fica para a tela do aviso. */
export function corpoDoCelular(body: string): string {
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  if (bytes(body) <= BYTES_NO_CELULAR) return body;
  const linhas = body.split("\n");
  while (linhas.length > 1 && bytes(linhas.join("\n")) > BYTES_NO_CELULAR) linhas.pop();
  // Uma linha só, comprida demais: um caractere tem no máximo 4 bytes.
  const cabe = linhas.join("\n");
  const texto = bytes(cabe) > BYTES_NO_CELULAR ? cabe.slice(0, BYTES_NO_CELULAR / 4) : cabe;
  return `${texto.trimEnd()}\nO resto está no app.`;
}

/** Texto dos canais de texto (e-mail, Telegram): o corpo, os botões e o link do app. */
export function eventText(body: string, botoes: Botao[], appLink: string): string {
  if (!botoes.length) return `${body}\n\n${appLink}`;
  const linhas = botoes.map((b) => `${b.rotulo}: ${b.href}`);
  if (!botoes.some((b) => b.href === appLink)) linhas.push(`Abrir no app: ${appLink}`);
  return [body, ...linhas].join("\n\n");
}

const BOTAO_DO_PROBLEMA: Partial<Record<TripAlert["type"], string>> = {
  credit_expiring: "Ver o crédito",
  missing_leg: "Ver as viagens",
  missing_return: "Ver as viagens",
};

function avisoDoAlerta(a: TripAlert): NotifyEvent {
  const credito = a.type === "credit_expiring";
  const falta = a.type === "missing_leg" || a.type === "missing_return";
  const path = credito
    ? "/app/creditos"
    : a.bookingIds[0] && !falta
      ? `/app/passagens/${a.bookingIds[0]}`
      : "/app";
  return {
    // O crédito já foi avisado com 30 dias, antes de 26/12/2026: a última semana é outro recado.
    key: `alert:${a.key}${credito ? ":ultima-semana" : ""}`,
    title: a.title,
    body: a.detail,
    path,
    urgent: false,
    botoes: [{ rotulo: BOTAO_DO_PROBLEMA[a.type] ?? "Ver a passagem", href: path }],
  };
}

interface Viagens {
  bookings: BookingRow[];
  flights: FlightRow[];
  credits: CreditRow[];
  now: string;
  homeCity?: string | null;
  /** Sem ela, não há aviso de passagem repetida na semana. */
  rotina?: Rotina | null;
}

const alertasPara = (quando: "hora" | "domingo", input: Viagens) => {
  const rotina = input.rotina ?? null;
  return alertasDaPessoa({ ...input, rotina }).filter(
    (a) => quandoAvisar(a, { flights: input.flights, now: input.now, rotina }) === quando,
  );
};

/** O que ainda pode esperar, uma linha cada, para o resumo de domingo. */
export const paraODomingo = (input: Viagens): string[] =>
  alertasPara("domingo", input).map((a) => `${a.title}. ${a.detail}`);

/**
 * Avisos devidos agora para um usuário. O chamador remove os que já foram
 * enviados (notification_log) e aplica a janela silenciosa.
 */
export function dueEvents(input: Viagens): NotifyEvent[] {
  const now = Date.parse(input.now);
  const bookings = new Map(input.bookings.map((b) => [b.id, b]));
  const events: NotifyEvent[] = [];

  for (const f of activeFlights(input.flights, bookings)) {
    const st = checkinState(f, input.now);
    if (st.state !== "open") continue;
    const tz = airportTimeZone(f.origin) ?? "America/Sao_Paulo";
    const when = formatInZone(f.departs_at, tz);
    const url = checkinRule(f.airline).url;
    const { dayBefore } = checkinReminderTimes(f);
    const path = `/app/passagens/${f.booking_id}`;
    const botoes = [
      ...(url ? [{ rotulo: "Fazer check-in", href: url }] : []),
      { rotulo: "Ver a passagem", href: path },
    ];
    if (now >= Date.parse(dayBefore)) {
      events.push({
        key: `checkin-24h:${f.id}:${f.departs_at}`,
        title: `Check-in pendente: ${f.origin} → ${f.destination}`,
        body: `Voo ${when}. Faltam menos de 24 horas.`,
        path,
        urgent: true,
        botoes,
      });
    } else {
      events.push({
        key: `checkin-open:${f.id}:${f.departs_at}`,
        title: `Check-in aberto: ${f.origin} → ${f.destination}`,
        body: `Voo ${when}.`,
        path,
        urgent: false,
        botoes,
      });
    }
  }

  events.push(...alertasPara("hora", input).map(avisoDoAlerta));
  return events;
}

/** Hora local "HH:MM" no fuso. */
function localHm(nowIso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(nowIso));
}

/** Verdadeiro se agora está na janela silenciosa (que pode cruzar a meia-noite). */
export function isQuietHours(
  nowIso: string,
  timeZone: string,
  start: string,
  end: string,
): boolean {
  const t = localHm(nowIso, timeZone);
  const s = start.slice(0, 5);
  const e = end.slice(0, 5);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

/** O aviso perde a utilidade antes de o silêncio da noite acabar? Então não espera. */
export function saiAntesDoSilencioAcabar(
  e: Pick<NotifyEvent, "expira">,
  nowIso: string,
  timeZone: string,
  quietEnd: string,
): boolean {
  if (!e.expira) return false;
  const minutos = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const falta = (minutos(quietEnd) - minutos(localHm(nowIso, timeZone)) + 1440) % 1440;
  return Date.parse(e.expira) <= Date.parse(nowIso) + falta * 60_000;
}

/** Os avisos a mandar: sem repetição, e com pressa os que vencem no silêncio da noite. */
export const prontosParaEnviar = (
  events: NotifyEvent[],
  nowIso: string,
  timeZone: string,
  quietEnd: string,
): NotifyEvent[] =>
  semOsCobertos(events).map((e) =>
    saiAntesDoSilencioAcabar(e, nowIso, timeZone, quietEnd) ? { ...e, urgent: true } : e,
  );

/** Tira o aviso de sempre que outro, mais completo, já está dizendo. */
export function semOsCobertos(events: NotifyEvent[]): NotifyEvent[] {
  const cobertos = new Set(events.flatMap((e) => e.cobre?.map((k) => `alert:${k}`) ?? []));
  return events.filter((e) => !cobertos.has(e.key));
}
