/**
 * O que chama na hora, o que espera o resumo de domingo e o que fica só no app (16 exemplos
 * aprovados pelo dono em 26/12/2026, em `quando.test.ts`). Lógica pura.
 */
import { diffDays } from "@/lib/holidays/dates";
import { cidadeDe, diaDaPartida } from "@/lib/prices/resolvidas";
import type { Rotina } from "@/lib/semanas/semanas";
import { todayInBrazil, type FlightRow } from "@/lib/trips/draft";
import type { TripAlert } from "@/lib/trips/rules";

export type Quando = "hora" | "domingo" | "app";

/** Voos que se chocam, compra repetida: na hora a partir desta distância. */
const DIAS_DO_PROBLEMA = 14;
/** Trecho sem passagem e passagem nova no Gmail: na hora a partir desta distância. */
export const DIAS_DO_VOO_PERTO = 7;

/** O trecho que falta leva de uma ponta da rotina à outra? */
function daRotina(a: TripAlert, flights: FlightRow[], rotina: Rotina | null): boolean {
  if (!rotina) return false;
  const [antes, depois] = a.flightIds.map((id) => flights.find((f) => f.id === id));
  if (!antes) return false;
  // Volta não comprada: o caminho contrário do voo de ida.
  const [de, para] = [antes.destination, depois?.origin ?? antes.origin].map(cidadeDe);
  return [rotina.ida, rotina.volta].some(
    (s) => s && cidadeDe(s.origin) === de && cidadeDe(s.destination) === para,
  );
}

export function quandoAvisar(
  a: TripAlert,
  { flights, now, rotina }: { flights: FlightRow[]; now: string; rotina: Rotina | null },
): Quando {
  const [proximo] = flights
    .filter((f) => a.flightIds.includes(f.id) && Date.parse(f.departs_at) > Date.parse(now))
    .map((f) => diffDays(todayInBrazil(now), diaDaPartida(f)))
    .sort((x, y) => x - y);
  // Sem voo pela frente, o problema é de agora: ela já está na outra cidade.
  const ate = (dias: number): Quando => ((proximo ?? 0) <= dias ? "hora" : "domingo");
  switch (a.type) {
    case "conflict":
    case "tight_connection":
    case "repeated_leg":
    case "duplicate":
    case "bus_and_flight":
      return ate(DIAS_DO_PROBLEMA);
    case "missing_leg":
    case "missing_return":
      // O da rotina tem o aviso de 7 dias (src/lib/semanas/falta-perto.ts) e a lista do resumo.
      return daRotina(a, flights, rotina) ? "app" : ate(DIAS_DO_VOO_PERTO);
    case "credit_expiring":
      return a.severity === "high" ? "hora" : "domingo";
    case "checkin": // o lembrete tem hora própria (`dueEvents`)
    case "check_date": // conferência de dados: só na tela
      return "app";
  }
}

/**
 * Passagem nova no Gmail, à espera da confirmação: na hora só com voo a até 7 dias. Trecho sem
 * data lida pode ser para amanhã: na hora também. Se todos os voos já passaram, só no app.
 */
export function quandoAvisarDaNova(partidas: string[], now: string): Quando {
  const hoje = todayInBrazil(now);
  const dias = partidas.map((p) => {
    const dia = p.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? diffDays(hoje, dia) : 0;
  });
  const pelaFrente = dias.filter((d) => d >= 0);
  if (dias.length && !pelaFrente.length) return "app";
  return Math.min(...pelaFrente, dias.length ? Infinity : 0) <= DIAS_DO_VOO_PERTO
    ? "hora"
    : "domingo";
}
