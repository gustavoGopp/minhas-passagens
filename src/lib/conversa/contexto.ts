/**
 * O que o app sabe na hora em que a pessoa fala: as viagens pela frente, as próximas
 * semanas da rotina, os monitores e os gastos. Lógica pura; quem lê do banco é carregar.ts.
 */
import { airportTimeZone } from "@/lib/airports";
import { addDays, weekday } from "@/lib/holidays/dates";
import { describeRule, WEEKDAYS_PT } from "@/lib/prices/rule";
import type { MonitorConfig } from "@/lib/prices/types";
import type { Perna, Rotina, Semana } from "@/lib/semanas/semanas";
import { datasOu } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";
import { checkinState } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import type { MonthLine } from "@/lib/trips/reports";
import { upcomingFlights } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";

export type MonitorDaConversa = Pick<
  MonitorConfig,
  "id" | "origin" | "destination" | "rule" | "target_cents" | "margin_cents" | "margin_pct"
> & { name: string | null; active: boolean };

/** Semanas da rotina que a conversa alcança. */
export const SEMANAS_DA_CONVERSA = 16;
const MAX_VIAGENS = 40;
/** Até quando depois da saída ainda faz sentido dizer "cancelaram meu voo". */
const RECENTE_MS = 12 * 3_600_000;

export interface Contexto {
  now: string;
  hoje: string;
  /** Trechos ativos pela frente, em ordem: v1, v2… */
  viagens: FlightRow[];
  /** Trechos ativos que saíram há pouco e não estão em `viagens`; não vão para a IA. */
  recentes: FlightRow[];
  passagens: Map<string, BookingRow>;
  /** Passagens com algum trecho que já partiu. */
  comTrechoUsado: Set<string>;
  /** s1, s2…; null sem monitor semanal. */
  semanas: Semana[] | null;
  rotina: Rotina | null;
  /** Só os ligados: m1, m2… */
  monitores: MonitorDaConversa[];
  meses: MonthLine[];
}

export function montarContexto(p: {
  now: string;
  timeZone: string;
  bookings: BookingRow[];
  flights: FlightRow[];
  semanas: Semana[] | null;
  rotina: Rotina | null;
  monitores: MonitorDaConversa[];
  meses: MonthLine[];
}): Contexto {
  const passagens = new Map(p.bookings.map((b) => [b.id, b]));
  const agora = Date.parse(p.now);
  const viagens = upcomingFlights(p.flights, passagens, p.now);
  const passou = p.flights.filter((f) => Date.parse(f.departs_at) < Date.parse(p.now));
  return {
    now: p.now,
    comTrechoUsado: new Set(passou.map((f) => f.booking_id)),
    hoje: utcToLocal(p.now, p.timeZone).slice(0, 10),
    viagens: viagens.slice(0, MAX_VIAGENS),
    recentes: p.flights.filter(
      (f) =>
        passagens.get(f.booking_id)?.status === "active" &&
        !viagens.includes(f) &&
        Date.parse(f.departs_at) <= agora &&
        agora - Date.parse(f.departs_at) < RECENTE_MS,
    ),
    passagens,
    semanas: p.semanas,
    rotina: p.rotina,
    monitores: p.monitores.filter((m) => m.active),
    meses: p.meses,
  };
}

/** O item do código curto ("v2" → o segundo); undefined se não existe. */
export function doCodigo<T>(letra: "v" | "s" | "m", codigo: string, lista: T[]): T | undefined {
  const m = /^([vsm])([1-9]\d{0,2})$/.exec(codigo.trim());
  return m && m[1] === letra ? lista[Number(m[2]) - 1] : undefined;
}

/** Partida no horário do aeroporto, "YYYY-MM-DDTHH:mm". */
export const partidaLocal = (f: Pick<FlightRow, "origin" | "departs_at">) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);

/** "seg 11/01/2027". */
const diaComAno = (dia: string) =>
  `${WEEKDAYS_PT[weekday(dia)].slice(0, 3)} ${dia.split("-").reverse().join("/")}`;

const SITUACAO: Record<Perna["tipo"], string> = {
  comprada: "comprada",
  falta: "falta comprar",
  "outro-meio": "vai por outro meio",
  "sem-viagem": "marcada como não viajo",
  feriado: "feriado, não precisa",
  passou: "já passou",
};
function perna(p: Perna | null) {
  if (!p) return "não faz parte da rotina";
  return p.tipo === "falta" ? `${SITUACAO.falta}, ${datasOu(p.datas)}` : SITUACAO[p.tipo];
}

/**
 * O resumo que vai para a IA: datas, rotas e alvos. Fica de fora o que ela não precisa:
 * localizador, passageiro, vendedor, valores pagos e os ids do banco.
 */
export function paraOModelo(c: Contexto) {
  const rota = (s: { origin: string; destination: string } | null | undefined) =>
    s ? `${s.origin} para ${s.destination}` : "não definida";
  return {
    hoje: diaComAno(c.hoje),
    // Dia da semana de cada data: a IA consulta em vez de fazer a conta.
    calendario: Array.from({ length: 35 }, (_, i) => diaComAno(addDays(c.hoje, i))),
    rotina: { ida: rota(c.rotina?.ida), volta: rota(c.rotina?.volta) },
    viagens: c.viagens.map((f, i) => {
      const local = partidaLocal(f);
      return {
        codigo: `v${i + 1}`,
        tipo: isBus(f.airline) ? "ônibus" : "voo",
        companhia: f.airline,
        rota: rota(f),
        dia: diaComAno(local.slice(0, 10)),
        hora: local.slice(11, 16),
        checkin: checkinState(f, c.now).state,
      };
    }),
    semanas: (c.semanas ?? []).map((s, i) => ({
      codigo: `s${i + 1}`,
      de: diaComAno(s.inicio),
      ate: diaComAno(s.fim),
      ida: perna(s.ida),
      volta: perna(s.volta),
    })),
    monitores: c.monitores.map((m, i) => ({
      codigo: `m${i + 1}`,
      rota: rota(m),
      dias: describeRule(m.rule),
      alvo_em_reais: m.target_cents / 100,
    })),
  };
}
