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

/** De quando é o preço na tela: "Google, hoje às 7h12", "Google, ontem", "Google, há 2 dias". */
export function googleQuando(vistoEm: string, now: string, timeZone: string): string {
  const antes = quandoFoiVisto(vistoEm, now, timeZone);
  if (antes) return `Google, ${antes.replace("visto ", "")}`;
  const local = utcToLocal(vistoEm, timeZone);
  const minutos = local.slice(14, 16);
  return `Google, hoje às ${Number(local.slice(11, 13))}h${minutos === "00" ? "" : minutos}`;
}

/** "R$ 240, qui 21/01 às 20:10"; sem a hora quando o app ainda não abriu o voo. */
export const reaisEDia = (p: Pick<PrecoVisto, "cents" | "date" | "time">) =>
  `${reaisCurtos(p.cents)}, ${diaEHora(p.date, p.time ?? undefined)}`;

/** "R$ 240, qui 21/01 às 20:10, visto ontem"; "R$ 240, qui 21/01, falta ver o voo". */
export function precoEmPalavras(p: PrecoVisto, now: string, timeZone: string): string {
  const visto = quandoFoiVisto(p.vistoEm, now, timeZone);
  return [reaisEDia(p), p.time === null && "falta ver o voo", visto].filter(Boolean).join(", ");
}
