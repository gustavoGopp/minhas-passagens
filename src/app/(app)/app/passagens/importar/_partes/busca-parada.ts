/**
 * Por que a última busca no Gmail parou, como aparece na tela (G2 da auditoria de telas).
 * O banco guarda o erro técnico (`mail_scans.last_error`); a tela diz o que fazer. Só o
 * teto diário de leituras, que já é uma frase do app, aparece como é.
 */
export function motivoDaBuscaParada(bruto: string | null, teto: string): string {
  if (bruto === teto) return `A última busca parou: ${teto}`;
  return "A última busca parou porque o Gmail não respondeu. Toque em “Procurar passagens no meu Gmail” para tentar de novo.";
}
