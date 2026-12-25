import "server-only";
import { createHash } from "node:crypto";
import { ESFORCO, FERRAMENTAS, FORMATO, MODELO_DA_CONVERSA } from "../agente";
import { paraOModelo } from "../contexto";
import { INSTRUCOES } from "../instrucoes";
import { cenario } from "./cenario";
import { FRASES } from "./frases";

/** O que a prova julgou: mudou o que vai para a IA ou uma frase, a nota antiga não vale. */
export function impressaoDaProva(): string {
  const { schema } = FORMATO;
  const frases = FRASES.map((f) => ({
    ...f,
    espera: { ...f.espera, texto: String(f.espera.texto), naoTexto: String(f.espera.naoTexto) },
  }));
  return createHash("sha256")
    .update(
      JSON.stringify([
        MODELO_DA_CONVERSA,
        ESFORCO,
        INSTRUCOES,
        FERRAMENTAS,
        schema,
        paraOModelo(cenario()),
        frases,
      ]),
    )
    .digest("hex");
}
