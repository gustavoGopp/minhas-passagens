import {
  diaDaPartida,
  emConexao,
  logoAposAIda,
  mesmasCidades,
  pernaDaSemana,
  type Trajeto,
} from "@/lib/prices/resolvidas";
import type { Sentido } from "./semanas";

/** Os voos de cada sentido, pela semana a que pertencem (a data da perna mais próxima). */
export function voosDoSentido<V extends Trajeto>(s: Sentido | null, voos: V[]): Map<string, V[]> {
  const porSemana = new Map<string, V[]>();
  if (!s) return porSemana;
  for (const f of voos) {
    if (!mesmasCidades(f, s) || emConexao(f, voos)) continue;
    const [primeira] = pernaDaSemana(s.dias, diaDaPartida(f), logoAposAIda(f, voos));
    porSemana.set(primeira, [...(porSemana.get(primeira) ?? []), f]);
  }
  return porSemana;
}
