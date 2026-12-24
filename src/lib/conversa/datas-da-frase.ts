/**
 * As datas que a pessoa escreveu, lidas sem IA, para conferir o que a IA entendeu: se ela
 * disse "dia 14" e a IA escolheu outro dia, o app pergunta em vez de gravar. Lógica pura.
 */
import { weekday } from "@/lib/holidays/dates";

const MESES = [
  "janeiro",
  "fevereiro",
  "marco",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

/** Minúsculas e sem acento: o ditado às vezes troca. */
const simples = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

interface Citada {
  dia: number;
  mes: number | null;
}

export function mesesCitados(frase: string): number[] {
  const t = simples(frase);
  return MESES.flatMap((m, i) => (new RegExp(`\\b${m}\\b`).test(t) ? [i + 1] : []));
}

function diasCitados(frase: string): Citada[] {
  const t = simples(frase);
  const citadas: Citada[] = [];
  const nota = (dia: string, mes: number | null) => {
    const d = Number(dia);
    if (d >= 1 && d <= 31 && (mes === null || (mes >= 1 && mes <= 12)))
      citadas.push({ dia: d, mes });
  };
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\b/g)) nota(m[1], Number(m[2]));
  for (const m of t.matchAll(/\b(\d{1,2}) de ([a-z]+)\b/g)) {
    const mes = MESES.indexOf(m[2]) + 1;
    if (mes) nota(m[1], mes);
  }
  for (const m of t.matchAll(/\bdias? (\d{1,2})(?!\d|\/|:|h\b| de [a-z])/g)) nota(m[1], null);
  return citadas;
}

const casa = (c: Citada, meses: number[], data: string) => {
  const [mes, dia] = [Number(data.slice(5, 7)), Number(data.slice(8, 10))];
  if (dia !== c.dia) return false;
  if (c.mes !== null) return c.mes === mes;
  return !meses.length || meses.includes(mes);
};

/**
 * As datas escolhidas combinam com o dia que a pessoa disse? Sem dia na frase, sim. Dia
 * sem mês vale para a primeira opção da lista que o contém ("dia 14" é o próximo dia 14).
 * `opcoes`: as datas de cada opção, em ordem.
 */
export function combinaComODia(frase: string, escolhidas: string[], opcoes: string[][]): boolean {
  const citadas = diasCitados(frase);
  if (!citadas.length) return true;
  const meses = mesesCitados(frase);
  const mesPorFora = meses.length > 0 || /\b(mes que vem|proximo mes)\b/.test(simples(frase));
  return citadas.some((c) => {
    if (!escolhidas.some((d) => casa(c, meses, d))) return false;
    if (c.mes !== null || mesPorFora) return true;
    const primeira = opcoes.find((datas) => datas.some((d) => casa(c, meses, d)));
    return !primeira || escolhidas.some((d) => primeira.includes(d));
  });
}

/** Há um dia escrito na frase? */
export const citaDia = (frase: string) => diasCitados(frase).length > 0;

/** O dia da semana escrito na frase é o de alguma das datas? Sem dia da semana, sim. */
export function combinaComODiaDaSemana(frase: string, datas: string[]): boolean {
  const t = simples(frase);
  const citados = DIAS.flatMap((d, i) => (new RegExp(`\\b${d}\\b`).test(t) ? [i] : []));
  return !citados.length || datas.some((d) => citados.includes(weekday(d)));
}
