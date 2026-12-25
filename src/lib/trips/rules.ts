import { airportTimeZone, findAirport } from "@/lib/airports";
import { DURACAO_DO_ONIBUS_MIN, isBus } from "./airlines";
import { checkinState } from "./checkin";
import { todayInBrazil, type BookingRow, type FlightRow } from "./draft";
import { emUso } from "./sem-uso";
import { utcToLocal } from "./time";

export type AlertType =
  | "checkin"
  | "conflict"
  | "tight_connection"
  | "missing_leg"
  | "missing_return"
  | "check_date"
  | "duplicate"
  | "bus_and_flight"
  /** Duas idas ou duas voltas na mesma semana (src/lib/semanas/repetidas.ts). */
  | "repeated_leg"
  | "credit_expiring";

export interface TripAlert {
  key: string;
  type: AlertType;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  flightIds: string[];
  bookingIds: string[];
}

/** Parte de uma passagem paga com um crédito (issue 124). */
export interface CreditUseRow {
  id: string;
  credit_id: string;
  booking_id: string;
  amount_cents: number;
}

export interface CreditRow {
  id: string;
  booking_id: string | null;
  kind: "refund" | "credit";
  provider: string | null;
  amount_cents: number;
  remaining_cents: number | null;
  currency: string;
  issued_on: string;
  expires_on: string | null;
  notes: string | null;
}

const HOUR = 3_600_000;
const MIN_CONNECTION_MIN = 60;
/** Sem chegada informada, assume 1h10 de voo (ponte aérea). */
const DEFAULT_DURATION = 70 * 60_000;
/** Entre um voo e o próximo: até 30 dias, é "Trecho faltando". */
const MISSING_LEG_WINDOW = 30 * 24 * HOUR;
/** Avisa da volta não comprada para idas que saem nos próximos 45 dias. */
const MISSING_RETURN_WINDOW_DAYS = 45;

const DEFAULT_BUS_DURATION = DURACAO_DO_ONIBUS_MIN * 60_000;

const arrival = (f: FlightRow) =>
  f.arrives_at
    ? Date.parse(f.arrives_at)
    : Date.parse(f.departs_at) + (isBus(f.airline) ? DEFAULT_BUS_DURATION : DEFAULT_DURATION);
const route = (f: FlightRow) => `${f.origin}→${f.destination}`;
const cidade = (iata: string) => findAirport(iata)?.city ?? iata;
const localDay = (f: FlightRow) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? "America/Sao_Paulo").slice(0, 10);
const brDate = (iso: string) => iso.split("-").reverse().join("/");

/** Trechos de reservas ativas que a pessoa vai usar, em ordem de partida. */
export function activeFlights(
  flights: FlightRow[],
  bookings: Map<string, Pick<BookingRow, "status">>,
): FlightRow[] {
  return flights
    .filter((f) => bookings.get(f.booking_id)?.status === "active" && emUso(f))
    .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
}

type Reservas = Map<string, BookingRow>;

/**
 * Duas pessoas no mesmo voo, na mesma passagem, são um trecho só para as regras de
 * horário e de volta. "Por outro meio" marcado para uma vale para as duas.
 */
export function semRepetirPassageiro(flights: FlightRow[]): FlightRow[] {
  const vistos = new Map<string, FlightRow>();
  for (const f of flights) {
    const k = `${f.booking_id}|${route(f)}|${Date.parse(f.departs_at)}`;
    const igual = vistos.get(k);
    vistos.set(
      k,
      igual
        ? {
            ...igual,
            ignore_missing_leg: igual.ignore_missing_leg || f.ignore_missing_leg,
            ignore_missing_return: igual.ignore_missing_return || f.ignore_missing_return,
          }
        : f,
    );
  }
  return [...vistos.values()];
}

/** Um ônibus e um voo no mesmo dia e na mesma rota: têm um recado próprio. */
const onibusEVoo = (a: FlightRow, b: FlightRow) =>
  isBus(a.airline) !== isBus(b.airline) && route(a) === route(b) && localDay(a) === localDay(b);

/** Check-in aberto e não feito. */
function avisosDeCheckin(flights: FlightRow[], nowIso: string): TripAlert[] {
  return flights.flatMap((f): TripAlert[] => {
    if (Date.parse(f.departs_at) < Date.parse(nowIso)) return [];
    const st = checkinState(f, nowIso);
    if (st.state !== "open") return [];
    return [
      {
        key: `checkin:${f.id}`,
        type: "checkin",
        severity: st.urgent ? "high" : "medium",
        title: `Check-in aberto: ${route(f)}`,
        detail: st.urgent
          ? "Faltam menos de 24 horas para o voo."
          : "O check-in online já está disponível.",
        flightIds: [f.id],
        bookingIds: [f.booking_id],
      },
    ];
  });
}

/**
 * O caminho entre as duas cidades, neste intervalo, foi comprado (direto ou com conexão) e a
 * pessoa não vai fazê-lo: ela sabe que ele falta.
 */
const deixouDeFazer = (
  parados: FlightRow[],
  t: { de: string; para: string; desde: string; ate?: string },
) => {
  const alcanca = new Set([cidade(t.de)]);
  const noIntervalo = parados
    .filter((f) => f.departs_at >= t.desde && (!t.ate || f.departs_at <= t.ate))
    .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
  for (const f of noIntervalo)
    if (alcanca.has(cidade(f.origin))) alcanca.add(cidade(f.destination));
  return alcanca.has(cidade(t.para));
};

/** Pares consecutivos: sobreposição, conexão curta e trecho faltando. */
function avisosDePares(flights: FlightRow[], parados: FlightRow[], now: number): TripAlert[] {
  const alerts: TripAlert[] = [];
  for (let i = 1; i < flights.length; i++) {
    const a = flights[i - 1];
    const b = flights[i];
    if (arrival(b) < now) continue; // só o que ainda importa
    if (onibusEVoo(a, b)) continue;
    const par = {
      flightIds: [a.id, b.id],
      bookingIds: [...new Set([a.booking_id, b.booking_id])],
    };
    const gap = Date.parse(b.departs_at) - arrival(a);
    // Na mesma passagem e sem hora de chegada, a duração é um chute: não acusa conflito.
    if (gap < 0 && a.booking_id === b.booking_id && !a.arrives_at && a.destination === b.origin)
      continue;
    if (gap < 0) {
      alerts.push({
        key: `conflict:${a.id}:${b.id}`,
        type: "conflict",
        severity: "high",
        title: `Conflito de horário: ${route(a)} e ${route(b)}`,
        detail: "Os dois voos se sobrepõem.",
        ...par,
      });
      continue;
    }
    // Conexão vendida na mesma passagem é problema da companhia, não da pessoa.
    if (
      a.destination === b.origin &&
      a.booking_id !== b.booking_id &&
      gap < MIN_CONNECTION_MIN * 60_000
    ) {
      alerts.push({
        key: `tight:${a.id}:${b.id}`,
        type: "tight_connection",
        severity: "high",
        title: `Conexão curta em ${b.origin}`,
        detail: `Só ${Math.round(gap / 60_000)} min entre a chegada e a próxima partida.`,
        ...par,
      });
    }
    if (
      a.destination !== b.origin &&
      !b.ignore_missing_leg &&
      gap <= MISSING_LEG_WINDOW &&
      !deixouDeFazer(parados, {
        de: a.destination,
        para: b.origin,
        desde: a.departs_at,
        ate: b.departs_at,
      })
    ) {
      alerts.push({
        key: `missing:${a.id}:${b.id}`,
        type: "missing_leg",
        severity: "medium",
        title: `Trecho faltando: ${a.destination} → ${b.origin}`,
        detail: `Você chega em ${a.destination} e o próximo voo sai de ${b.origin} (${brDate(localDay(b))}).`,
        ...par,
      });
    }
  }
  return alerts;
}

/**
 * Volta não comprada: a ida termina fora da cidade de casa e depois dela não há voo, ou
 * o próximo sai de outra cidade, sem ir para casa, mais de 30 dias depois (issue 121). Até 30 dias, quem
 * avisa é "Trecho faltando".
 */
function avisosDeVolta(
  flights: FlightRow[],
  parados: FlightRow[],
  now: number,
  homeCity?: string | null,
): TripAlert[] {
  if (!homeCity) return [];
  return flights.flatMap((ida, i): TripAlert[] => {
    const cidade = findAirport(ida.destination)?.city;
    const falta = Date.parse(ida.departs_at) - now;
    if (!cidade || cidade === homeCity || ida.ignore_missing_return) return [];
    if (falta < 0 || falta > MISSING_RETURN_WINDOW_DAYS * 24 * HOUR) return [];
    const proximo = flights[i + 1];
    if (
      proximo &&
      (proximo.ignore_missing_leg ||
        findAirport(proximo.origin)?.city === cidade ||
        findAirport(proximo.destination)?.city === homeCity ||
        Date.parse(proximo.departs_at) - arrival(ida) <= MISSING_LEG_WINDOW)
    )
      return [];
    const parada = deixouDeFazer(parados, {
      de: ida.destination,
      para: homeCity,
      desde: ida.departs_at,
      ate: proximo?.departs_at,
    });
    if (parada) return [];
    return [
      {
        key: `return:${ida.id}`,
        type: "missing_return",
        severity: "medium",
        title: `Volta não comprada: ${cidade} → ${homeCity}`,
        detail: `Você chega em ${ida.destination} em ${brDate(localDay(ida))} e não há voo de volta para ${homeCity}.`,
        flightIds: [ida.id],
        bookingIds: [ida.booking_id],
      },
    ];
  });
}

/** Voo já feito, com a compra até tantos dias depois dele: não há o que conferir. */
const DIAS_SEM_PERGUNTA = 180;

/**
 * Data a conferir: voo antes da data da compra (ano lido errado na importação, por exemplo).
 * Voo já feito só entra com mais de 180 dias de diferença: aí o ano pode estar errado e a
 * viagem ainda está por vir (regra aprovada pelo dono em 24/12).
 */
function avisosDeData(flights: FlightRow[], bookings: Reservas, now: number): TripAlert[] {
  return flights.flatMap((f): TripAlert[] => {
    const b = bookings.get(f.booking_id);
    const day = localDay(f);
    if (!b?.purchased_on || day >= b.purchased_on) return [];
    const dias = Math.round((Date.parse(b.purchased_on) - Date.parse(day)) / (24 * HOUR));
    if (arrival(f) < now && dias <= DIAS_SEM_PERGUNTA) return [];
    return [
      {
        key: `checkdate:${f.id}:${f.departs_at}:${b.purchased_on}`,
        type: "check_date",
        severity: "medium",
        title: `Confira a data: ${route(f)}`,
        detail: `O voo (${brDate(day)}) está antes da compra (${brDate(b.purchased_on)}). O ano pode estar errado: edite a passagem ou apague se não for sua.`,
        flightIds: [f.id],
        bookingIds: [f.booking_id],
      },
    ];
  });
}

const reservasDe = (list: FlightRow[]) => [...new Set(list.map((f) => f.booking_id))];

/**
 * Compra duplicada: mesma rota, mesmo dia local, reservas diferentes, só entre voos ou só
 * entre ônibus. Um ônibus e um voo no mesmo dia ganham um recado próprio (issue 128). O que
 * já passou só conta se veio da importação de e-mail (repetida dobra os gastos).
 */
function avisosDeRepetida(flights: FlightRow[], bookings: Reservas, now: number): TripAlert[] {
  const alerts: TripAlert[] = [];
  const doEmail = (id: string) => bookings.get(id)?.source === "email";
  const passou = (f: FlightRow) => arrival(f) < now;
  const groups = new Map<string, FlightRow[]>();
  for (const f of flights) {
    if (passou(f) && !doEmail(f.booking_id)) continue;
    const k = `${route(f)}|${localDay(f)}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  for (const [k, todos] of groups) {
    const [r, day] = k.split("|");
    const onibus = todos.filter((f) => isBus(f.airline));
    const voos = todos.filter((f) => !isBus(f.airline));
    for (const list of [voos, onibus]) {
      const bookingIds = reservasDe(list);
      if (bookingIds.length < 2) continue;
      if (list.every(passou) && !bookingIds.every(doEmail)) continue;
      alerts.push({
        key: list === voos ? `dup:${k}` : `dup:${k}|onibus`,
        type: "duplicate",
        severity: "high",
        title: `Possível compra duplicada: ${r}`,
        detail: `${bookingIds.length} reservas diferentes para ${brDate(day)}.`,
        flightIds: list.map((f) => f.id),
        bookingIds,
      });
    }
    // Só serve para cancelar um dos dois: depois que um saiu, não há o que fazer.
    if (onibus.length && voos.length && todos.every((f) => Date.parse(f.departs_at) >= now))
      alerts.push({
        key: `bus:${k}`,
        type: "bus_and_flight",
        severity: "medium",
        title: `Ônibus e voo no mesmo dia: ${r}, ${brDate(day)}`,
        detail: "Você tem ônibus e voo nesse dia. Cancele o que não for usar.",
        flightIds: todos.map((f) => f.id),
        bookingIds: reservasDe(todos),
      });
  }
  return alerts;
}

/** Créditos vencendo em até 30 dias. */
function avisosDeCredito(credits: CreditRow[], nowIso: string): TripAlert[] {
  return credits.flatMap((c): TripAlert[] => {
    if (c.kind !== "credit" || !c.expires_on || (c.remaining_cents ?? c.amount_cents) <= 0)
      return [];
    // Dias de calendário entre hoje (em Brasília) e a validade.
    const days = Math.round(
      (Date.parse(c.expires_on) - Date.parse(todayInBrazil(nowIso))) / (24 * HOUR),
    );
    if (days < 0 || days > 30) return [];
    return [
      {
        key: `credit:${c.id}`,
        type: "credit_expiring",
        severity: days <= 7 ? "high" : "medium",
        title: `Crédito vence em ${days} dia${days === 1 ? "" : "s"}`,
        detail: `${c.provider ?? "Crédito"} · validade ${brDate(c.expires_on)}.`,
        flightIds: [],
        bookingIds: c.booking_id ? [c.booking_id] : [],
      },
    ];
  });
}

export function computeAlerts(input: {
  bookings: BookingRow[];
  flights: FlightRow[];
  credits?: CreditRow[];
  now: string;
  /** Cidade onde a pessoa mora (perfil). Sem ela, não há aviso de volta não comprada. */
  homeCity?: string | null;
}): TripAlert[] {
  const bookings: Reservas = new Map(input.bookings.map((b) => [b.id, b]));
  const now = Date.parse(input.now);
  const flights = activeFlights(input.flights, bookings);
  const trechos = semRepetirPassageiro(flights);
  const parados = input.flights.filter(
    (f) => f.sem_uso === "nao_viajo" && bookings.get(f.booking_id)?.status === "active",
  );
  const alerts = [
    ...avisosDeCheckin(flights, input.now),
    ...avisosDePares(trechos, parados, now),
    ...avisosDeVolta(trechos, parados, now, input.homeCity),
    ...avisosDeData(flights, bookings, now),
    ...avisosDeRepetida(flights, bookings, now),
    ...avisosDeCredito(input.credits ?? [], input.now),
  ];
  const order = { high: 0, medium: 1, low: 2 };
  return alerts.sort((x, y) => order[x.severity] - order[y.severity]);
}
