/** As próximas semanas em palavras, para o painel e para o resumo de domingo. */
import { diffDays } from "@/lib/holidays/dates";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import { utcToLocal } from "@/lib/trips/time";
import type { PrecoVisto } from "./semanas";

/** "2027-01-21" → "21/01". */
export const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "21 ou 22/01"; quando o mês muda no meio, "31/01 ou 01/02". */
export function datasOu(datas: string[]): string {
  const ultima = datas[datas.length - 1];
  const mesmoMes = datas.every((d) => d.slice(0, 7) === ultima.slice(0, 7));
  const antes = datas.slice(0, -1).map((d) => (mesmoMes ? d.slice(8, 10) : ddmm(d)));
  return antes.length ? `${antes.join(", ")} ou ${ddmm(ultima)}` : ddmm(ultima);
}

/** "visto ontem", "visto há 2 dias"; null quando o preço é de hoje. */
export function quandoFoiVisto(vistoEm: string, now: string, timeZone: string): string | null {
  const dia = (iso: string) => utcToLocal(iso, timeZone).slice(0, 10);
  const dias = diffDays(dia(vistoEm), dia(now));
  if (dias <= 0) return null;
  return dias === 1 ? "visto ontem" : `visto há ${dias} dias`;
}

/** O preço da fonte grátis pode já não existir (dono, 28/12/2026); null se o Google viu. */
export const semConfirmar = (p: PrecoVisto) =>
  p.confirmado === false ? "não confirmado no Google" : null;

/** "R$ 240, qui 21/01 às 20:10, visto ontem". */
export function precoEmPalavras(
  p: PrecoVisto,
  now: string,
  timeZone: string,
  /** `hoje`: o que dizer do preço visto hoje; sem isto, nada. */
  { hoje = null, companhia = null }: { hoje?: string | null; companhia?: string | null } = {},
): string {
  return [
    reaisCurtos(p.cents),
    diaEHora(p.date, p.time),
    quandoFoiVisto(p.vistoEm, now, timeZone) ?? hoje,
    companhia,
    semConfirmar(p),
  ]
    .filter(Boolean)
    .join(", ");
}
