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

/**
 * Os meses do gráfico de Gastos, do mais antigo ao mais novo: até 12 seguidos, com o mês
 * sem compra valendo zero. Vazio quando não há o que comparar.
 */
export function mesesDoGrafico(
  meses: { month: string; netCents: number }[],
): { month: string; netCents: number }[] {
  if (!meses.length) return [];
  const valor = new Map(meses.map((m) => [m.month, m.netCents]));
  const emOrdem = [...valor.keys()].sort();
  const indice = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1;
  const fim = indice(emOrdem[emOrdem.length - 1]);
  const inicio = Math.max(indice(emOrdem[0]), fim - 11);
  const seguidos = Array.from({ length: fim - inicio + 1 }, (_, i) => {
    const n = inicio + i;
    const month = `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
    return { month, netCents: valor.get(month) ?? 0 };
  });
  return seguidos.length > 1 && seguidos.some((m) => m.netCents > 0) ? seguidos : [];
}
