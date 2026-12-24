/** Das passagens para os voos da tela do dia (ver capa.ts). Lógica pura. */
import { airportTimeZone, findAirport, findForeignAirport } from "@/lib/airports";
import { DEFAULT_DURATION_MIN } from "@/lib/calendar/ics";
import { addDays } from "@/lib/holidays/dates";
import { mudancaDoVoo, type MudancaDeVoo } from "@/lib/mail/mudancas";
import { cidadeDe, emConexao, mesmasCidades } from "@/lib/prices/resolvidas";
import { airlineName, DURACAO_DO_ONIBUS_MIN, isBus } from "@/lib/trips/airlines";
import { checkinRule } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { chegada, diaDoTrecho } from "@/lib/trips/passagem";
import { localToUtc, utcToLocal } from "@/lib/trips/time";
import { numeroDoVoo } from "@/lib/trips/visual";
import type { VooDoDia } from "./capa";
import { ceuDe } from "./ceu";

const HORA_MS = 3_600_000;
const HORAS_ANTES_DA_MADRUGADA = 6;
/** "Quase sempre": 4 das 6 viagens mais próximas no mesmo sentido. */
const VIAGENS_QUE_CONTAM = 6;
const QUASE_SEMPRE = 4;

/** "Galeão – Tom Jobim" vira "Galeão", como está nas placas. */
function nomeCurto(iata: string): string {
  const nome = findAirport(iata)?.name ?? findForeignAirport(iata)?.city ?? iata;
  return nome.split(" – ")[0];
}

const ponta = (iata: string) => ({ codigo: iata, nome: nomeCurto(iata) });

/** O aeroporto de quase todas as viagens, ou null quando não há um. */
function deSempre(aeroportos: string[]): string | null {
  return aeroportos.find((a) => aeroportos.filter((x) => x === a).length >= QUASE_SEMPRE) ?? null;
}

function costume(f: FlightRow, ativos: FlightRow[], homeCity: string | null) {
  const nada = { diferente: [], igual: null };
  const voos = ativos.filter((v) => !isBus(v.airline));
  if (isBus(f.airline) || emConexao(f, voos)) return nada;
  const sai = Date.parse(f.departs_at);
  const longe = (v: FlightRow) => Math.abs(Date.parse(v.departs_at) - sai);
  const mesmoVoo = (a: FlightRow, b: FlightRow) =>
    a.origin === b.origin && Date.parse(a.departs_at) === Date.parse(b.departs_at);
  const perto = voos
    .filter((v) => mesmasCidades(v, f) && !mesmoVoo(v, f) && !emConexao(v, voos))
    // Duas pessoas no mesmo voo são uma viagem só.
    .filter((v, i, lista) => lista.findIndex((x) => mesmoVoo(x, v)) === i)
    .sort((a, b) => longe(a) - longe(b))
    .slice(0, VIAGENS_QUE_CONTAM);
  const [de, para] = [
    deSempre(perto.map((v) => v.origin)),
    deSempre(perto.map((v) => v.destination)),
  ];
  const diferente = [
    de && de !== f.origin ? `é ${nomeCurto(f.origin).toUpperCase()}, não ${nomeCurto(de)}` : null,
    para && para !== f.destination
      ? `chega em ${nomeCurto(f.destination).toUpperCase()}, não em ${nomeCurto(para)}`
      : null,
  ].filter((t) => t !== null);
  const viagens =
    cidadeDe(f.origin) === homeCity
      ? "idas"
      : cidadeDe(f.destination) === homeCity
        ? "voltas"
        : "viagens";
  return {
    diferente,
    igual:
      de === f.origin && para === f.destination
        ? `Mesmos aeroportos das suas outras ${viagens}`
        : null,
  };
}

function instantes(f: FlightRow) {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  const local = utcToLocal(f.departs_at, tz);
  const dia = local.slice(0, 10);
  const sai = Date.parse(f.departs_at);
  const informada = f.arrives_at ? Date.parse(f.arrives_at) : NaN;
  const duracao = isBus(f.airline) ? DURACAO_DO_ONIBUS_MIN : DEFAULT_DURATION_MIN;
  const chega = informada > sai ? informada : sai + duracao * 60_000;
  const diaDe = Date.parse(localToUtc(`${dia}T00:00`, tz));
  return {
    hora: local.slice(11, 16),
    comeca: Math.min(diaDe, sai - HORAS_ANTES_DA_MADRUGADA * HORA_MS),
    sai,
    chega,
    fim: chega + HORA_MS,
    diaDe,
    diaAte: Date.parse(localToUtc(`${addDays(dia, 1)}T00:00`, tz)),
  };
}

function checkinDe(f: FlightRow, sai: number): VooDoDia["checkin"] {
  if (isBus(f.airline)) return null;
  const regra = checkinRule(f.airline);
  return {
    feito: f.checkin_done,
    abre: sai - regra.opensHoursBefore * HORA_MS,
    fecha: sai - regra.closesMinutesBefore * 60_000,
  };
}

/**
 * Os voos ativos que ainda têm tela pela frente (até uma hora depois da chegada prevista),
 * em ordem de saída. Cancelada e remarcada não entram, nem na comparação.
 */
export function voosDoDia(input: {
  flights: FlightRow[];
  bookings: Pick<BookingRow, "id" | "status" | "locator" | "seller">[];
  mudancas: MudancaDeVoo[];
  homeCity: string | null;
  now: string;
}): VooDoDia[] {
  const ativas = new Map(input.bookings.filter((b) => b.status === "active").map((b) => [b.id, b]));
  const ativos = input.flights.filter((f) => ativas.has(f.booking_id));
  const agora = Date.parse(input.now);
  return ativos
    .map((f) => ({ f, quando: instantes(f) }))
    .filter(({ quando }) => quando.fim > agora)
    .sort((a, b) => a.quando.sai - b.quando.sai)
    .map(({ f, quando }) => {
      const b = ativas.get(f.booking_id);
      const onibus = isBus(f.airline);
      return {
        id: f.id,
        bookingId: f.booking_id,
        onibus,
        ...quando,
        // Contado a partir da própria saída, para vir sem "hoje" nem "amanhã".
        dia: diaDoTrecho(f, f.departs_at).replace(/^hoje, /, ""),
        chegada: chegada(f),
        de: ponta(f.origin),
        para: ponta(f.destination),
        embarque: onibus ? f.origin_place || null : null,
        desembarque: onibus ? f.destination_place || null : null,
        quem: onibus
          ? (b?.seller ?? null)
          : [airlineName(f.airline), numeroDoVoo(f.flight_number, f.airline)]
              .filter(Boolean)
              .join(" "),
        localizador: b?.locator ?? null,
        ...costume(f, ativos, input.homeCity),
        mudanca: mudancaDoVoo(input.mudancas, f, ativos),
        checkin: checkinDe(f, quando.sai),
        ceu: ceuDe(f.origin, quando.hora),
      };
    });
}
