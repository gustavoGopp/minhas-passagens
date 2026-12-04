import { isKnownAirport, listAirports } from "@/lib/airports";
import { campoDoErro } from "./campo-do-erro";

/**
 * Cidade no lugar do código (M3 da auditoria de telas). O campo De/Para guarda 3 letras;
 * "Rio" vira "RIO", que não é aeroporto. Quando as 3 letras não são código conhecido e
 * começam o nome de uma cidade da lista brasileira, a tela pergunta qual aeroporto e o
 * salvar recusa até a escolha. Código conhecido (BEL, CUR…) e 3 letras sem cidade (ZZZ)
 * seguem o caminho de sempre.
 */
export interface AeroportoDaCidade {
  iata: string;
  nome: string;
  cidade: string;
}

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toUpperCase();

export function aeroportosDaCidade(texto: string): AeroportoDaCidade[] {
  const t = texto.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(t) || isKnownAirport(t)) return [];
  return listAirports()
    .filter((a) =>
      semAcento(a.city)
        .replace(/[^A-Z]/g, "")
        .startsWith(t),
    )
    .map((a) => ({ iata: a.iata, nome: a.name, cidade: a.city }));
}

/** "SAL não é código de aeroporto. Quis dizer Salvador (SSA)?" ou "… Qual destes?". */
export function perguntaDaCidade(texto: string, opcoes: readonly AeroportoDaCidade[]): string {
  const t = texto.trim().toUpperCase();
  const [so] = opcoes;
  return opcoes.length === 1
    ? `${t} não é código de aeroporto. Quis dizer ${so.cidade} (${so.iata})?`
    : `${t} não é código de aeroporto. Qual destes?`;
}

/** O primeiro De/Para com cidade no lugar do código, para o salvar recusar com o campo marcado. */
export function cidadeNoLugarDoCodigo(
  raw: unknown,
): { chave: string; nome: string; mensagem: string } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const legs = (raw as { legs?: unknown }).legs;
  if (!Array.isArray(legs)) return null;
  for (const [i, l] of legs.entries()) {
    if (typeof l !== "object" || l === null) continue;
    for (const lado of ["origin", "destination"] as const) {
      const v = (l as Record<string, unknown>)[lado];
      if (typeof v !== "string" || !aeroportosDaCidade(v).length) continue;
      const campo = campoDoErro(["legs", i, lado]);
      if (!campo) continue;
      const t = v.trim().toUpperCase();
      return {
        ...campo,
        mensagem: `${t} não é código de aeroporto. Toque no aeroporto certo, embaixo do campo.`,
      };
    }
  }
  return null;
}
