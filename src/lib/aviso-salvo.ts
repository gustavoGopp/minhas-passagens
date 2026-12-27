/**
 * Aviso de "salvo" (visual A3): depois de salvar, a tela seguinte mostra uma linha
 * discreta. O aviso viaja no endereço (`?salvo=1`, `?salvas=3`), é validado aqui,
 * porque o endereço é dado de fora, e sai do endereço logo depois de aparecer.
 */

const TEXTO = {
  passagem: () => "Passagem salva.",
  monitor: () => "Monitor salvo.",
  busca: () => "Busca salva.",
  ajustes: () => "Ajustes salvos.",
  passagens: (n: number) => (n === 1 ? "1 passagem salva." : `${n} passagens salvas.`),
} as const;

/** Mais que isso não vem de um salvamento do app. */
const MAXIMO = 50;

export function avisoDeSalvo(
  tipo: keyof typeof TEXTO,
  valor: string | string[] | undefined,
): string | null {
  if (typeof valor !== "string" || !/^\d{1,2}$/.test(valor)) return null;
  const n = Number(valor);
  if (n < 1 || n > MAXIMO) return null;
  return TEXTO[tipo](n);
}

/** O mesmo endereço (caminho, busca e âncora) sem o parâmetro `nome`. */
export function semParametro(endereco: string, nome: string): string {
  const url = new URL(endereco, "http://x");
  url.searchParams.delete(nome);
  return `${url.pathname}${url.search}${url.hash}`;
}
