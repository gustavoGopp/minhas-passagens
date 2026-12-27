// Partes puras do registro de falhas (P23): o texto guardado. A gravação fica em
// src/lib/falhas.ts.

const LIMITE_MENSAGEM = 500;
const LIMITE_ORIGEM = 120;

function cortar(texto: string, limite: number): string {
  return texto.length <= limite ? texto : `${texto.slice(0, limite - 1)}…`;
}

/** E-mail vira "f***@dominio": o registro serve para diagnóstico, não para identificar alguém. */
function esconderEmails(texto: string): string {
  return texto.replace(
    /([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g,
    "$1***@$2",
  );
}

/** Mensagem curta, de uma linha, a partir de qualquer coisa que tenha sido lançada. */
export function textoDaFalha(erro: unknown): string {
  let texto = "";
  if (typeof erro === "string") texto = erro;
  else if (erro && typeof erro === "object" && "message" in erro) {
    texto = String((erro as { message: unknown }).message ?? "");
    const digest = (erro as { digest?: unknown }).digest;
    if (texto && typeof digest === "string" && digest) texto = `${texto} (digest ${digest})`;
  }
  texto = esconderEmails(texto.replace(/\s+/g, " ").trim());
  return cortar(texto || "erro sem mensagem", LIMITE_MENSAGEM);
}

export function origemValida(origem: string): string {
  return cortar(origem.replace(/\s+/g, " ").trim() || "desconhecida", LIMITE_ORIGEM);
}

export interface LinhaDeFalha {
  origem: string;
  mensagem: string;
  criado_em: string;
}
