/** Monitor de datas escolhidas cujas datas já passaram: não há mais o que checar. Lógica pura. */
import { addDays } from "@/lib/holidays/dates";
import type { MonitorRule } from "./types";

/** `hoje` é uma data local. Semanal e feriadão sempre têm datas novas. */
export function jaPassou(rule: MonitorRule, hoje: string): boolean {
  if (rule.kind !== "dates") return false;
  const fins = rule.ranges.flatMap((r) => (r.end ? [r.end] : []));
  return fins.length > 0 && fins.every((fim) => fim < hoje);
}

/**
 * Os que a limpeza diária pausa. `now` é em UTC, que vira o dia antes do Brasil: um dia
 * de folga evita pausar um monitor na véspera.
 */
export function vencidos(monitores: { id: string; rule: MonitorRule }[], now: string): string[] {
  const ontem = addDays(now.slice(0, 10), -1);
  return monitores.filter((m) => jaPassou(m.rule, ontem)).map((m) => m.id);
}

/**
 * A pessoa trocou as datas de um monitor vencido: ele volta a checar. O app o tinha
 * pausado sozinho, e "Monitor ligado" fica escondido em "Mais opções".
 */
export const ganhouDatasNovas = (antes: MonitorRule, depois: MonitorRule, hoje: string) =>
  jaPassou(antes, hoje) && !jaPassou(depois, hoje);
