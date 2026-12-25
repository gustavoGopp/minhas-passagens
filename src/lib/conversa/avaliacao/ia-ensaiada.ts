/** Uma IA de papel para os testes: devolve, em ordem, as respostas combinadas. */
import Anthropic from "@anthropic-ai/sdk";
import type { PedidoDaIA, RespostaDaIA } from "../schema";

export type Lance =
  | { usa: { nome: string; pedido: object }[] }
  | { diz: string; mostrar?: string[]; tela?: RespostaDaIA["tela"] }
  | { cru: string; parada?: Anthropic.StopReason }
  /** A resposta que a IA de verdade deu na prova. */
  | { gravada: Gravada }
  /** A rede caiu antes da resposta. */
  | { caiu: true };

/** O que se guarda de cada resposta da IA de verdade: o bastante para repetir a conversa. */
export interface Gravada {
  content: unknown[];
  stop_reason: string | null;
}

const VAZIO: Omit<PedidoDaIA, "acao"> = {
  palavras: "",
  viagens: [],
  semanas: [],
  monitores: [],
  valor: null,
  milhas: null,
  companhia: "nao_dita",
  localizador: "",
  vendedor: "",
  comprados: [],
  de_outro_jeito: false,
  proibido: "nenhum",
};
export type PedidoCurto = Partial<PedidoDaIA> & Pick<PedidoDaIA, "acao">;
export const pedido = (x: PedidoCurto): PedidoDaIA => ({ ...VAZIO, ...x });
/** A ferramenta, com os pedidos na ordem da frase. */
export const registrar = (...pedidos: PedidoCurto[]) => ({
  nome: "registrar",
  pedido: { pedidos: pedidos.map(pedido) },
});

const MENSAGEM = {
  id: "msg_teste",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  stop_sequence: null,
  usage: { input_tokens: 1000, output_tokens: 100 },
};

export function iaEnsaiada(...lances: Lance[]) {
  const pedidos: Anthropic.MessageCreateParamsNonStreaming[] = [];
  // O cliente é o de verdade; só a rede é de papel.
  const cliente = new Anthropic({
    apiKey: "chave-ficticia",
    maxRetries: 0,
    fetch: async (_url, init) => {
      pedidos.push(JSON.parse(String(init?.body)));
      const lance = lances[pedidos.length - 1];
      if (!lance) return Response.json({ type: "error" }, { status: 500 });
      if ("caiu" in lance) throw new TypeError("rede");
      return Response.json(resposta(lance, pedidos.length));
    },
  });
  return { cliente, pedidos };
}

function resposta(lance: Exclude<Lance, { caiu: true }>, passo: number) {
  if ("gravada" in lance)
    return { ...MENSAGEM, content: lance.gravada.content, stop_reason: lance.gravada.stop_reason };
  const usa = "usa" in lance ? lance.usa : null;
  const texto =
    "cru" in lance
      ? lance.cru
      : "diz" in lance
        ? JSON.stringify({
            texto: lance.diz,
            mostrar: lance.mostrar ?? [],
            tela: lance.tela ?? "nenhuma",
          })
        : "";
  return {
    ...MENSAGEM,
    content: usa
      ? usa.map((u, i) => ({
          type: "tool_use",
          id: `uso-${passo}-${i}`,
          name: u.nome,
          input: u.pedido,
        }))
      : [{ type: "text", text: texto }],
    stop_reason: usa ? "tool_use" : (("parada" in lance ? lance.parada : undefined) ?? "end_turn"),
  };
}
