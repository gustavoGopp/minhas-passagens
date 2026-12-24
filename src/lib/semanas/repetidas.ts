/**
 * Passagem repetida na semana (tabela da quarta entrega, parte 1): duas idas, ou duas
 * voltas, da rotina na mesma semana, sem a viagem contrária no meio. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { diaEHora } from "@/lib/prices/detalhe";
import { cidadeDe, diaDaPartida } from "@/lib/prices/resolvidas";
import { airlineName } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import {
  activeFlights,
  computeAlerts,
  semRepetirPassageiro,
  type CreditRow,
  type TripAlert,
} from "@/lib/trips/rules";
import { utcToLocal } from "@/lib/trips/time";
import type { Rotina } from "./semanas";
import { voosDoSentido } from "./voos-do-sentido";

const emLista = (itens: string[]) =>
  itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;

const partida = (f: FlightRow) => Date.parse(f.departs_at);

function emPalavras(f: FlightRow): string {
  const local = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
  const quando = diaEHora(local.slice(0, 10), local.slice(11, 16));
  return `${airlineName(f.airline)} ${quando}, ${f.origin} → ${f.destination}`;
}

/**
 * Os trechos da semana, separados onde a pessoa voltou à cidade de partida: direto, com
 * conexão, de outra cidade, de ônibus ou por outro meio.
 */
function semViagemNoMeio(daSemana: FlightRow[], voos: FlightRow[]): FlightRow[][] {
  const grupos: FlightRow[][] = [];
  for (const f of daSemana) {
    const grupo = grupos.at(-1);
    const antes = grupo?.at(-1);
    const separa =
      !antes ||
      f.ignore_missing_leg ||
      antes.ignore_missing_return ||
      voos.some(
        (v) =>
          cidadeDe(v.destination) === cidadeDe(f.origin) &&
          partida(v) > partida(antes) &&
          partida(v) < partida(f),
      );
    if (separa) grupos.push([f]);
    else grupo!.push(f);
  }
  return grupos;
}

function alerta(qual: "ida" | "volta", grupo: FlightRow[], now: number): TripAlert[] {
  const reservas = new Set(grupo.map((f) => f.booking_id));
  // A mesma rota no mesmo dia já tem o aviso de compra repetida, ou o de ônibus e voo.
  const viagens = new Set(grupo.map((f) => `${f.origin}|${f.destination}|${diaDaPartida(f)}`));
  if (reservas.size < 2 || viagens.size < 2 || partida(grupo[grupo.length - 1]) <= now) return [];
  const quantas = grupo.length === 2 ? "Duas" : String(grupo.length);
  const dias = [...new Set(grupo.map((f) => diaEHora(diaDaPartida(f))))];
  // A primeira passagem da lista é a que o aviso abre: a próxima a sair.
  const pelaFrente = grupo.filter((f) => partida(f) > now);
  return [
    {
      // As duas últimas: a primeira de três some da conta depois que passa.
      key: `repetida:${grupo
        .slice(-2)
        .map((f) => f.id)
        .join(":")}`,
      type: "repeated_leg",
      severity: "high",
      title: `${quantas} ${qual}s na mesma semana: ${emLista(dias)}`,
      detail: `${grupo.map(emPalavras).join("; ")}. Cancele a que não for usar.`,
      flightIds: grupo.map((f) => f.id),
      bookingIds: [...new Set([...pelaFrente, ...grupo].map((f) => f.booking_id))],
    },
  ];
}

function repetidasNaSemana(rotina: Rotina, voos: FlightRow[], now: number): TripAlert[] {
  return (["ida", "volta"] as const).flatMap((qual) =>
    [...voosDoSentido(rotina[qual], voos).values()].flatMap((daSemana) =>
      semViagemNoMeio(daSemana, voos).flatMap((grupo) => alerta(qual, grupo, now)),
    ),
  );
}

/**
 * Todos os avisos de viagem da pessoa: os de sempre mais a passagem repetida na semana. Entre
 * duas idas, "Trecho faltando" pediria para comprar a volta: vale só o aviso da repetida.
 */
export function alertasDaPessoa(input: {
  bookings: BookingRow[];
  flights: FlightRow[];
  credits?: CreditRow[];
  now: string;
  homeCity?: string | null;
  rotina: Rotina | null;
}): TripAlert[] {
  const alertas = computeAlerts(input);
  if (!input.rotina) return alertas;
  const voos = semRepetirPassageiro(
    activeFlights(input.flights, new Map(input.bookings.map((b) => [b.id, b]))),
  );
  const repetidas = repetidasNaSemana(input.rotina, voos, Date.parse(input.now));
  const entreRepetidas = (a: TripAlert) =>
    a.type === "missing_leg" &&
    repetidas.some((r) => a.flightIds.every((id) => r.flightIds.includes(id)));
  return [...repetidas, ...alertas.filter((a) => !entreRepetidas(a))];
}
