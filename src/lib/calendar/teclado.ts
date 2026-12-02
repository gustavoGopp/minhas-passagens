import { addDays, isoDate, weekday } from "@/lib/holidays/dates";

/**
 * Teclado na grade do mês do Calendário: as setas andam um dia para os lados e uma
 * semana para cima e para baixo; Início e Fim vão ao domingo e ao sábado da mesma
 * semana. A grade mostra um mês só, então ninguém sai dele: na borda, `null`.
 */

const PASSO: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

const mesDe = (dia: string) => dia.slice(0, 7);

export function diaVizinho(dia: string, tecla: string): string | null {
  let alvo: string;
  if (tecla in PASSO) alvo = addDays(dia, PASSO[tecla]);
  else if (tecla === "Home") alvo = addDays(dia, -weekday(dia));
  else if (tecla === "End") alvo = addDays(dia, 6 - weekday(dia));
  else return null;
  if (mesDe(alvo) === mesDe(dia)) return alvo;
  // Início e Fim param no primeiro ou no último dia do mês; as setas não saem dele.
  if (tecla === "Home") return `${mesDe(dia)}-01`;
  if (tecla === "End")
    return addDays(isoDate(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) + 1, 1), -1);
  return null;
}

/** O único dia da grade na ordem do Tab: o aberto, senão hoje, senão o dia 1. */
export function diaComFoco(ano: number, mes: number, hoje: string, aberto: string | null): string {
  const doMes = (d: string | null) => d != null && mesDe(d) === isoDate(ano, mes, 1).slice(0, 7);
  if (doMes(aberto)) return aberto!;
  if (doMes(hoje)) return hoje;
  return isoDate(ano, mes, 1);
}
