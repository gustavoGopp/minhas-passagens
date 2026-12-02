import { isRealDate } from "./time";

/**
 * Data que chega no endereço de Nova passagem (`?data=2026-12-10`), vinda de
 * "Adicionar passagem nesta data" no Calendário. O endereço é dado de fora: só passa
 * uma data que existe, no formato AAAA-MM-DD.
 */
export function dataDoEndereco(busca: { data?: string | string[] }): string | null {
  const v = busca.data;
  return typeof v === "string" && isRealDate(v) ? v : null;
}

/**
 * Partida do trecho 1 nesse dia. O campo do formulário pede data e hora juntas; a hora
 * começa em 00:00 e a pessoa precisa conferir antes de salvar ("Conferi a hora").
 */
export const partidaNaData = (data: string) => `${data}T00:00`;
