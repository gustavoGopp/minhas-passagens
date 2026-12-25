/**
 * Dois dias do mesmo trecho com preços parecidos: ganha o que dá mais tempo em casa (regra 7
 * da compra de mentira, aprovada pelo dono em 24/12/2026). Lógica pura.
 */

/** Até esta diferença, vale o voo que dá mais tempo em casa. */
const DIFERENCA_PEQUENA = 3_000;

interface Opcao {
  date: string;
  cents: number;
}

/**
 * Entre os preços que cabem no teto, o mais barato; até R$ 30 acima dele, ganha a ida mais
 * tarde (segunda) e a volta mais cedo (quinta).
 */
export function escolherODia<T extends Opcao>(cabem: T[], qual: "ida" | "volta"): T | null {
  const menor = Math.min(...cabem.map((c) => c.cents));
  const maisCasa = (a: T, b: T) =>
    qual === "ida" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
  const [escolhida = null] = cabem
    .filter((c) => c.cents - menor <= DIFERENCA_PEQUENA)
    .sort((a, b) => maisCasa(a, b) || a.cents - b.cents);
  return escolhida;
}
