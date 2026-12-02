/**
 * Situação de cada chave e do Gmail na tela Integrações, em palavras; o ícone vem
 * do tipo. Sem amarelo: "validar" usa ícone neutro. Lógica pura.
 */
import type { Provider } from "./repo";

export type TipoDeSituacao = "ligada" | "validar" | "nenhuma";

export interface Situacao {
  tipo: TipoDeSituacao;
  texto: string;
}

/** As chaves do dia a dia, na ordem de uso; as opcionais ficam recolhidas. */
export const CHAVES_PRINCIPAIS: Provider[] = ["travelpayouts", "anthropic", "resend"];
export const CHAVES_OPCIONAIS: Provider[] = ["serpapi", "duffel"];

/** "••••FIC1" → "FIC1"; sem final legível, nada. */
function finalDa(keyHint: string): string {
  const final = keyHint.replace(/^[•…]+/, "");
  return final ? `, final ${final}` : "";
}

export function situacaoDaChave(atual: { status: string; key_hint: string } | null): Situacao {
  if (!atual) return { tipo: "nenhuma", texto: "Não configurada" };
  if (atual.status === "active")
    return { tipo: "ligada", texto: `Ligada${finalDa(atual.key_hint)}` };
  return { tipo: "validar", texto: `Precisa validar${finalDa(atual.key_hint)}` };
}

export function situacaoDoGmail(conta: { status: string } | null): Situacao {
  if (conta?.status === "active") return { tipo: "ligada", texto: "Conectado" };
  if (conta?.status === "expired") return { tipo: "validar", texto: "Acesso expirado" };
  return { tipo: "nenhuma", texto: "Não conectado" };
}
