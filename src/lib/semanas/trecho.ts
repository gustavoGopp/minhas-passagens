/** Um trecho da rotina que falta comprar, na tela dele. Lógica pura. */
import { nearThreshold } from "@/lib/prices/alerts";
import type { MonitorConfig } from "@/lib/prices/types";
import type { PrecoVisto } from "./semanas";
import { isRealDate, utcToLocal } from "@/lib/trips/time";

type Qual = "ida" | "volta";

/** `dia`: o primeiro dia do trecho naquela semana, que diz qual é ela. */
export const enderecoDoTrecho = (qual: Qual, dia: string) => `/app/trecho/${qual}-${dia}`;

/** O trecho do endereço; null se ele veio errado. */
export function lerTrecho(id: string): { qual: Qual; dia: string } | null {
  const m = /^(ida|volta)-(\d{4}-\d{2}-\d{2})$/.exec(id);
  return m && isRealDate(m[2]) ? { qual: m[1] as Qual, dia: m[2] } : null;
}

export type Teto = Pick<MonitorConfig, "target_cents" | "margin_cents" | "margin_pct">;

/** O preço diante do teto; null quando está acima do que a pessoa aceita. */
export function tetoEmPalavras(
  cents: number,
  teto: Teto,
): { dentro: boolean; texto: string } | null {
  if (cents <= teto.target_cents) return { dentro: true, texto: "Dentro do teto" };
  return cents <= nearThreshold(teto) ? { dentro: false, texto: "Perto do teto" } : null;
}

/** O menor preço visto em cada dia, do mais antigo para o mais novo, para o gráfico. */
export function historicoDoTrecho(
  vistos: { vistoEm: string; cents: number }[],
  timeZone: string,
): { at: string; cents: number }[] {
  const porDia = new Map<string, { at: string; cents: number }>();
  for (const { vistoEm, cents } of vistos) {
    const dia = utcToLocal(vistoEm, timeZone).slice(0, 10);
    const antes = porDia.get(dia);
    if (!antes || cents < antes.cents) porDia.set(dia, { at: vistoEm, cents });
  }
  return [...porDia.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** O mais barato de cada dia, do menor preço para o maior. */
export function menorDeCadaDia(precos: PrecoVisto[]): PrecoVisto[] {
  const porDia = new Map<string, PrecoVisto>();
  for (const p of precos) {
    const atual = porDia.get(p.date);
    if (!atual || p.cents < atual.cents) porDia.set(p.date, p);
  }
  return [...porDia.values()].sort((a, b) => a.cents - b.cents || a.date.localeCompare(b.date));
}
