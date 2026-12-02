/**
 * Rota que chega no endereço de Nova passagem (`?de=CGH&para=GIG`), vinda de
 * "Adicionar trecho". O endereço é dado de fora: só código de aeroporto de 3 letras
 * passa; sem origem válida, nada é preenchido.
 */
type Valor = string | string[] | undefined;

const codigo = (v: Valor) =>
  typeof v === "string" && /^[A-Za-z]{3}$/.test(v) ? v.toUpperCase() : "";

export function rotaDoEndereco(busca: { de?: Valor; para?: Valor }): {
  de: string;
  para: string;
} | null {
  const de = codigo(busca.de);
  return de ? { de, para: codigo(busca.para) } : null;
}
