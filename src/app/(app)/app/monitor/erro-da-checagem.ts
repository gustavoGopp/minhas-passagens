/**
 * Erro da última checagem como aparece na tela (G2 da auditoria de telas). O banco guarda
 * o texto técnico (`last_error`), para diagnóstico; a tela mostra uma frase em português
 * que diz o que fazer. Texto que o app não reconhece vira a frase de "não respondeu":
 * nunca aparece o erro cru.
 */
export const CHAVE_RECUSADA = "A fonte de preços recusou a chave. Cadastre outra em Ajustes.";
const NAO_RESPONDEU = "A fonte de preços não respondeu. O app tenta de novo na próxima checagem.";
const SEM_BUSCAS =
  "As buscas grátis do mês no Google acabaram. Elas voltam no dia 1º; até lá, vale o último preço, com a data.";
const SEM_GOOGLE =
  "O Google não respondeu na última busca. Vale o último preço, com a data. O app tenta de novo na próxima manhã.";
const REGRA_ESTRANHA = "O app não entendeu as datas deste monitor. Abra Editar e salve de novo.";
/** Já em português e com o que fazer (src/lib/prices/repo.ts e verificar-agora.ts). */
const PRONTAS = new Set([
  "Configure a chave do provedor em Ajustes → Chaves.",
  "Configure a chave do Google (SerpApi) em Ajustes → Chaves.",
  "O Google recusou a chave. Confira em Ajustes → Chaves.",
  "Monitor não encontrado.",
]);

export function erroDaChecagem(bruto: string | null | undefined): string | null {
  if (!bruto) return null;
  if (PRONTAS.has(bruto)) return bruto;
  if (bruto.startsWith("As buscas do mês no Google")) return SEM_BUSCAS;
  if (bruto.startsWith("O Google não respondeu")) return SEM_GOOGLE;
  if (/recusou a chave|token inv[aá]lido|unauthori[sz]ed|forbidden|\b40[13]\b/i.test(bruto))
    return CHAVE_RECUSADA;
  if (/Regra do monitor .* fora do formato/.test(bruto)) return REGRA_ESTRANHA;
  return NAO_RESPONDEU;
}
