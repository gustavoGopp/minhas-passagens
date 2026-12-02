/**
 * Situação de uma chave e do Gmail na tela Integrações (visual A3): sempre com
 * palavra; o ícone e a cor vêm do tom. Verde só quando está funcionando.
 */

export type TomDaSituacao = "ok" | "neutro" | "problema";
export interface Situacao {
  palavra: string;
  tom: TomDaSituacao;
}

export function situacaoDaChave(
  chave: { status: "active" | "invalid"; key_hint: string } | null,
): Situacao {
  if (!chave) return { palavra: "Não cadastrada", tom: "neutro" };
  if (chave.status === "active")
    return { palavra: `Ativa, termina em ${chave.key_hint}`, tom: "ok" };
  return { palavra: `Não funcionou, cadastre outra (${chave.key_hint})`, tom: "problema" };
}

export function situacaoDoGmail(conta: { status: "active" | "expired" } | null): Situacao {
  if (!conta) return { palavra: "Não conectado", tom: "neutro" };
  if (conta.status === "active") return { palavra: "Conectado", tom: "ok" };
  return { palavra: "Acesso expirado, conecte de novo", tom: "problema" };
}
