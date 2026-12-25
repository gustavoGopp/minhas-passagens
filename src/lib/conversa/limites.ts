/** O que uma conversa pode gastar e guardar. Números aprovados pelo dono em 25/12/2026. */

/** Teto do dia para falar com o app: R$ 1, contado a R$ 5,70 o dólar. */
export const TETO_DO_DIA_USD = 0.175;
export const MENSAGEM_DO_TETO_DA_CONVERSA =
  "Por hoje já usei o R$ 1 combinado para conversar. Amanhã eu volto; as telas do app continuam funcionando.";

/** Quantas vezes a IA pode ser chamada para responder uma frase. */
export const MAX_PASSOS = 6;
/** Quantas vezes a resposta que os cartões não provam volta para a IA. */
export const MAX_CORRECOES = 2;
/** A pessoa está esperando: passou disso, melhor dizer que não deu. */
export const ESPERA_TOTAL_MS = 45_000;
export const ESPERA_POR_PASSO_MS = 25_000;

/** Quantas falas o app lembra na mesma conversa. */
export const FALAS_LEMBRADAS = 6;
export const MAX_FALA = 1200;
