/** Contas só de apresentação: não mudam dado nem regra. Lógica pura. */

/** "G31234" lido como "G3 1234"; o que não começa com o código da companhia fica igual. */
export function numeroDoVoo(numero: string | null, companhia: string): string | null {
  const n = numero?.trim();
  if (!n) return null;
  const codigo = companhia.trim().toUpperCase();
  const resto = n.slice(codigo.length).trim();
  if (!codigo || !n.toUpperCase().startsWith(codigo) || !/^\d+$/.test(resto)) return n;
  return `${codigo} ${resto}`;
}

/**
 * Largura (0 a 100) da barra de cada linha de um grupo de Gastos, pelo maior valor.
 * null quando não há o que comparar.
 */
export function barras(cents: number[]): (number | null)[] {
  const maior = Math.max(0, ...cents);
  if (cents.length < 2 || maior === 0) return cents.map(() => null);
  return cents.map((c) => Math.round((Math.max(0, c) / maior) * 100));
}
