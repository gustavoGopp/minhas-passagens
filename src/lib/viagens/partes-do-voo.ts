import { airportTimeZone } from "@/lib/airports";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

const DIA_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** O dia, "sex", "04/12" e "19:00", no horário local do aeroporto de partida. */
export function partesDoVoo(f: Pick<FlightRow, "origin" | "departs_at">) {
  const local = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
  const dia = local.slice(0, 10);
  return {
    dia,
    semana: DIA_DA_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()],
    data: `${local.slice(8, 10)}/${local.slice(5, 7)}`,
    hora: local.slice(11, 16),
  };
}
