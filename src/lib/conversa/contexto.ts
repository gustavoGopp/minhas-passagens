/**
 * O que o app sabe na hora em que a pessoa fala: as viagens pela frente, as próximas
 * semanas da rotina, os monitores e os gastos. Lógica pura; quem lê do banco é carregar.ts.
 */
import { mesmasCidades } from "@/lib/prices/resolvidas";
import { airportTimeZone } from "@/lib/airports";
import { nomeDoFeriado } from "@/lib/holidays/nome";
import { addDays, weekday } from "@/lib/holidays/dates";
import type { HolidayEvent } from "@/lib/holidays/types";
import { describeRule, WEEKDAYS_PT } from "@/lib/prices/rule";
import type { MonitorConfig } from "@/lib/prices/types";
import type { Perna, Rotina, Semana } from "@/lib/semanas/semanas";
import { datasOu, precoEmPalavras } from "@/lib/semanas/textos";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { checkinState } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import type { MonthLine } from "@/lib/trips/reports";
import type { TripAlert } from "@/lib/trips/rules";
import { naoTerminados } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";

export type MonitorDaConversa = Pick<
  MonitorConfig,
  "id" | "origin" | "destination" | "rule" | "target_cents" | "margin_cents" | "margin_pct"
> & { name: string | null; active: boolean };

/** Semanas da rotina que a conversa alcança. */
export const SEMANAS_DA_CONVERSA = 16;
const MAX_VIAGENS = 40;
/** Até onde vão os feriados que a conversa conhece. */
const DIAS_DE_FERIADO = 130;
/** Até quando depois da saída ainda faz sentido dizer "cancelaram meu voo". */
const RECENTE_MS = 12 * 3_600_000;

export interface Contexto {
  now: string;
  timeZone: string;
  hoje: string;
  /** Trechos ativos pela frente, em ordem: v1, v2… */
  viagens: FlightRow[];
  /** Trechos ativos que saíram há pouco e não estão em `viagens`; não vão para a IA. */
  recentes: FlightRow[];
  /** Os outros trechos (já feitos, cancelados), do mais novo para o mais velho: h1, h2… */
  historico: FlightRow[];
  passagens: Map<string, BookingRow>;
  /** Passagens com algum trecho que já partiu. */
  comTrechoUsado: Set<string>;
  /** s1, s2…; null sem monitor semanal. */
  semanas: Semana[] | null;
  rotina: Rotina | null;
  /** Só os ligados: m1, m2… */
  monitores: MonitorDaConversa[];
  meses: MonthLine[];
  /** Feriados e pontos facultativos pela frente: f1, f2… */
  feriados: HolidayEvent[];
  /** O que "Precisa de você" diria das viagens: a1, a2… */
  avisos: TripAlert[];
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
  feriados?: HolidayEvent[];
  avisos?: TripAlert[];
}): Contexto {
  const passagens = new Map(p.bookings.map((b) => [b.id, b]));
  const agora = Date.parse(p.now);
  const viagens = naoTerminados(p.flights, passagens, p.now);
  const passou = p.flights.filter((f) => Date.parse(f.departs_at) < Date.parse(p.now));
  const hoje = utcToLocal(p.now, p.timeZone).slice(0, 10);
  const pelaFrente = viagens.slice(0, MAX_VIAGENS);
  return {
    now: p.now,
    timeZone: p.timeZone,
    comTrechoUsado: new Set(passou.map((f) => f.booking_id)),
    hoje,
    viagens: pelaFrente,
    historico: p.flights
      .filter((f) => !pelaFrente.includes(f))
      .sort((a, b) => b.departs_at.localeCompare(a.departs_at)),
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
    // Só dia sem trabalho, e nunca o calendário religioso: a IA não precisa saber dele.
    feriados: (p.feriados ?? [])
      .filter(
        (h) =>
          h.kind !== "observance" &&
          h.source !== "jewish" &&
          h.source !== "christian" &&
          h.endDate >= hoje &&
          h.date <= addDays(hoje, DIAS_DE_FERIADO),
      )
      .sort((a, b) => a.date.localeCompare(b.date)),
    avisos: p.avisos ?? [],
  };
}

/**
 * O fim de semana em casa fica entre a volta de uma semana e a ida da seguinte: é assim que
 * a pessoa fala ("já comprei para o fim de semana do dia 9?"). Um por semana, menos a última.
 */
export interface FimDeSemana {
  sabado: string;
  domingo: string;
  /** Posição das semanas em `semanas`. */
  volta: number;
  ida: number;
}
export function finsDeSemana(c: Contexto): FimDeSemana[] {
  return (c.semanas ?? []).flatMap((s, i) => {
    const seguinte = c.semanas?.[i + 1];
    if (!seguinte || seguinte.inicio !== addDays(s.fim, 1)) return [];
    // A semana de trabalho começa no domingo ou na segunda: o sábado é o último antes dela.
    const sabado = addDays(seguinte.inicio, -((weekday(seguinte.inicio) + 1) % 7));
    return [{ sabado, domingo: addDays(sabado, 1), volta: i, ida: i + 1 }];
  });
}

/** O item do código curto ("v2" → o segundo); undefined se não existe. */
export function doCodigo<T>(
  letra: "v" | "h" | "s" | "m" | "f" | "a",
  codigo: string,
  lista: T[],
): T | undefined {
  const m = /^([vhsmfa])([1-9]\d{0,2})$/.exec(codigo.trim());
  return m && m[1] === letra ? lista[Number(m[2]) - 1] : undefined;
}

/** Ida ou volta da rotina; null se a viagem é de outra rota. */
export function sentidoDe(f: Pick<FlightRow, "origin" | "destination">, c: Contexto) {
  const { ida, volta } = c.rotina ?? {};
  if (ida && mesmasCidades(ida, f)) return "ida";
  return volta && mesmasCidades(volta, f) ? "volta" : null;
}

/** Partida no horário do aeroporto, "YYYY-MM-DDTHH:mm". */
export const partidaLocal = (f: Pick<FlightRow, "origin" | "departs_at">) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);

/** "seg 11/01/2027". */
export const diaComAno = (dia: string) =>
  `${WEEKDAYS_PT[weekday(dia)].slice(0, 3)} ${dia.split("-").reverse().join("/")}`;

export const SITUACAO: Record<Perna["tipo"], string> = {
  comprada: "comprada",
  falta: "falta comprar",
  "outro-meio": "vai por outro meio",
  "sem-uso": "comprada, mas ela não vai usar",
  "sem-viagem": "marcada como não viajo",
  feriado: "feriado, não precisa",
  passou: "já passou",
};
function perna(p: Perna | null, c: Contexto) {
  if (!p) return "não faz parte da rotina";
  if (p.tipo === "comprada") {
    const i = c.viagens.findIndex((f) => f.id === p.voo.id);
    return i < 0 ? SITUACAO.comprada : `${SITUACAO.comprada} (v${i + 1})`;
  }
  if (p.tipo !== "falta") return SITUACAO[p.tipo];
  const preco = p.preco
    ? `; menor preço visto ${precoEmPalavras(p.preco, c.now, c.timeZone)}`
    : "; nenhum preço visto nos últimos dias";
  return `${SITUACAO.falta}, ${datasOu(p.datas)}${preco}`;
}

const rotaPara = (s: { origin: string; destination: string } | null | undefined) =>
  s ? `${s.origin} para ${s.destination}` : "não definida";

/** Uma viagem como a IA a vê: sem localizador, passageiro nem valor. */
export function viagemParaAIA(f: FlightRow) {
  const local = partidaLocal(f);
  return {
    tipo: isBus(f.airline) ? "ônibus" : "voo",
    companhia: airlineName(f.airline),
    rota: rotaPara(f),
    dia: diaComAno(local.slice(0, 10)),
    hora: local.slice(11, 16),
    ...(f.sem_uso ? { nao_vai_usar: true } : {}),
  };
}

/**
 * O resumo que vai para a IA: datas, rotas, alvos e preços vistos. Fica de fora o que ela
 * não precisa: localizador, passageiro, vendedor, valores pagos e os ids do banco.
 */
export function paraOModelo(c: Contexto) {
  return {
    hoje: diaComAno(c.hoje),
    // Dia da semana de cada data: a IA consulta em vez de fazer a conta.
    calendario: Array.from({ length: 35 }, (_, i) => diaComAno(addDays(c.hoje, i))),
    rotina: { ida: rotaPara(c.rotina?.ida), volta: rotaPara(c.rotina?.volta) },
    viagens: c.viagens.map((f, i) => ({
      codigo: `v${i + 1}`,
      ...viagemParaAIA(f),
      checkin: checkinState(f, c.now).state,
    })),
    semanas: (c.semanas ?? []).map((s, i) => ({
      codigo: `s${i + 1}`,
      de: diaComAno(s.inicio),
      ate: diaComAno(s.fim),
      ida: perna(s.ida, c),
      volta: perna(s.volta, c),
    })),
    fins_de_semana: finsDeSemana(c).map((x) => ({
      sabado: diaComAno(x.sabado),
      domingo: diaComAno(x.domingo),
      volta_para_casa: `s${x.volta + 1}.volta`,
      ida_seguinte: `s${x.ida + 1}.ida`,
    })),
    feriados: c.feriados.map((h, i) => ({
      codigo: `f${i + 1}`,
      dia: diaComAno(h.date),
      ...(h.endDate !== h.date ? { ate: diaComAno(h.endDate) } : {}),
      nome: nomeDoFeriado(h),
      facultativo: h.kind === "optional",
    })),
    avisos: c.avisos.map((a, i) => ({
      codigo: `a${i + 1}`,
      titulo: a.title,
      viagens: c.viagens.flatMap((f, j) => (a.flightIds.includes(f.id) ? [`v${j + 1}`] : [])),
    })),
    monitores: c.monitores.map((m, i) => ({
      codigo: `m${i + 1}`,
      rota: rotaPara(m),
      dias: describeRule(m.rule),
      alvo_em_reais: m.target_cents / 100,
    })),
  };
}
