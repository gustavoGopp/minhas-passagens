import { reaisCurtos } from "@/lib/prices/lista";

/** Menos que isto é arredondamento entre as fontes, não mudança de preço. */
const MUDANCA_MINIMA = 100;

/** O preço de agora diante do que o app tinha visto (regra 12). */
export function precoMudou(visto: number, agora: number): string {
  if (Math.abs(agora - visto) < MUDANCA_MINIMA) return "O mesmo preço que o app viu.";
  return `${agora > visto ? "Subiu" : "Caiu"}: era ${reaisCurtos(visto)} quando o app viu.`;
}
