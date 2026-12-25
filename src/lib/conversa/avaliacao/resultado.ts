/** O que a prova com a IA de verdade grava em tests/avaliacao-conversa/resultado.json. */
import { z } from "zod";

const contagem = z.object({ certas: z.number(), total: z.number() });
export const resultadoSchema = z.object({
  /** O que foi julgado (impressao.ts): mudou, a nota não vale mais. */
  impressao: z.string(),
  quando: z.string(),
  execucao: z.string().optional(),
  modelo: z.string(),
  esforco: z.string(),
  placar: z.object({
    armadilhas: contagem,
    outras: contagem,
    sempreErradas: z.array(z.number()),
    gravouIndevido: z.array(z.number()),
    aprovada: z.boolean(),
  }),
  respostas: z.number(),
  chamadas: z.number(),
  segundos: z.object({ metade: z.number(), pior: z.number() }),
  custo_usd: z.number(),
  /** Somando as rodadas anteriores: o dono aprovou até R$ 10 no teste todo. */
  gasto_total_usd: z.number(),
  detalhe: z.array(
    z.object({
      frase: z.number(),
      vez: z.number(),
      erros: z.array(z.string()),
      tipo: z.string(),
      texto: z.string(),
      cartoes: z.array(z.string()),
      /** O que a IA respondeu em cada passo: prova.test.ts repete a conversa com isto. */
      gravadas: z.array(
        z.object({ content: z.array(z.unknown()), stop_reason: z.string().nullable() }),
      ),
    }),
  ),
});
export type Resultado = z.infer<typeof resultadoSchema>;
