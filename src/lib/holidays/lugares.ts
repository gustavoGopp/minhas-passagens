/**
 * As cidades da rotina (issue 125): as duas pontas dos monitores de toda semana. O perfil
 * guarda um estado e uma cidade só; os feriados da outra ponta entram por aqui.
 */
import { findAirport } from "@/lib/airports";
import { cidadeDe } from "@/lib/prices/resolvidas";
import type { MonitorRule } from "@/lib/prices/types";
import { listCities } from "./brazil";
import type { Lugar } from "./types";

/** Estado e cidade dos feriados de um aeroporto brasileiro; fora da lista, null. */
export function lugarDe(iata: string): Lugar | null {
  const uf = findAirport(iata)?.uf;
  if (!uf) return null;
  const cidade = cidadeDe(iata);
  return { uf, city: listCities(uf).find((c) => c.name === cidade)?.code ?? null };
}

export function lugaresDaRotina(
  monitores: { active: boolean; origin: string; destination: string; rule: MonitorRule }[],
): Lugar[] {
  const lugares = monitores
    .filter((m) => m.active && m.rule.kind === "weekly")
    .flatMap((m) => [lugarDe(m.origin), lugarDe(m.destination)])
    .filter((l) => l !== null);
  return [...new Map(lugares.map((l) => [`${l.uf}|${l.city}`, l])).values()];
}
