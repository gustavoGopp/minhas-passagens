import { airportTimeZone } from "@/lib/airports";
import { holidaysNear, type HolidayEvent } from "@/lib/holidays";
import { utcToLocal } from "@/lib/trips/time";

// Feriado perto de um voo: só o selo nas telas. Os avisos de feriado saíram com o exemplo 14,
// aprovado pelo dono em 26/12/2026.

/** Feriado a até 3 dias de um voo meu. */
const NEAR_FLIGHT_DAYS = 3;
/** Até onde o calendário mostra os feriadões. */
export const LONG_WEEKEND_WEEKS = 8;

/** Data local da partida no aeroporto de origem. */
export function flightLocalDate(f: { origin: string; departs_at: string }): string {
  return utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? "America/Sao_Paulo").slice(0, 10);
}

/**
 * Feriados (e facultativos) perto de um voo, para o selo "feriado perto". Datas comemorativas
 * (ex.: Chanucá) ficam de fora, mas continuam tirando o preço da média de 30 dias no monitor.
 */
export function holidaysNearFlight(
  holidays: HolidayEvent[],
  f: { origin: string; departs_at: string },
  days = NEAR_FLIGHT_DAYS,
): HolidayEvent[] {
  return holidaysNear(holidays, flightLocalDate(f), days).filter((h) => h.kind !== "observance");
}
