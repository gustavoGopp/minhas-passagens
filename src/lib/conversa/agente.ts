import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { mensagemDeErro, type Chamada } from "@/lib/extract/extract";
import { buscarViagens } from "./buscar";
import { paraOModelo, type Contexto } from "./contexto";
import { simples } from "./datas-da-frase";
import { TELAS, type Decisao } from "./decidir";
import { somarGastos, type ContaDeGastos } from "./gastos";
import { INSTRUCOES } from "./instrucoes";
import { ESPERA_POR_PASSO_MS, ESPERA_TOTAL_MS, MAX_CORRECOES, MAX_PASSOS } from "./limites";
import type { Fala } from "./memoria";
import { mostrar } from "./mostrar";
import { pedeRegistro, perguntaOuSupoe } from "./pede-registro";
import { decidirPedidos } from "./plano";
import {
  buscaSchema,
  gastosSchema,
  registroSchema,
  respostaSchema,
  type PedidoDaIA,
  type RespostaDaIA,
} from "./schema";
import { conferirPedido, conferirTexto } from "./verdade";

/** O modelo mais barato (decisão do dono, 24 e 25/12); muda só com a prova (avaliacao/). */
export const MODELO_DA_CONVERSA = "claude-haiku-5-5";

export type ClienteDaConversa = Pick<Anthropic, "messages">;

export interface Falado {
  frase: string;
  /** As últimas falas desta conversa. */
  conversa: Fala[];
  /** O pedido que ficou esperando a resposta a uma pergunta do app. */
  antes?: { frase: string; acao: string };
}

export type Respondido = (
  { ok: true; decisao: Decisao; acao: string } | { ok: false; error: string }
) & { chamadas: Chamada[] };

const NAO_DEU = "Não consegui responder agora. Tente de novo.";
const DEMOROU = "A IA demorou para responder. Tente de novo.";

const FALTOU_REGISTRAR =
  "O app não mostrou essa resposta: a pessoa contou ou pediu algo que se registra. Chame registrar com tudo o que a frase traz, também o que o app não faz (nao_faco).";

const esquema = (s: z.ZodType) => zodOutputFormat(s).schema as Anthropic.Tool["input_schema"];
export const ESFORCO = "medium";
export const FORMATO = zodOutputFormat(respostaSchema);
export const FERRAMENTAS: Anthropic.Tool[] = [
  {
    name: "buscar_viagens",
    description:
      "Procura viagens por dia da partida, também as já feitas e as canceladas. Use só para o que não está em contexto.viagens. Devolve códigos h1, h2... para mostrar.",
    input_schema: esquema(buscaSchema),
    strict: true,
  },
  {
    name: "somar_gastos",
    description:
      "Soma o que a pessoa pagou em passagens compradas num período de meses, com a mais cara e a média por trecho. Um mês só: de e ate iguais. Devolve os códigos g1, g1.cara e g1.media para mostrar.",
    input_schema: esquema(gastosSchema),
    strict: true,
  },
  {
    name: "registrar",
    description:
      "Leva ao app o que a pessoa CONTOU que aconteceu e o que ela pediu para marcar ou ligar no app. Uma chamada só, com todos os pedidos da frase. Nunca para perguntas. O app confere, monta o cartão e pede o toque dela.",
    input_schema: esquema(registroSchema),
    strict: true,
  },
];

/** "Já comprei para o fim de semana?" pergunta; não conta uma compra. */
function pareceSoPergunta(frase: string, e: PedidoDaIA): boolean {
  if (perguntaOuSupoe(frase)) return true;
  if (e.acao !== "comprei" || e.valor !== null || e.localizador) return false;
  const t = simples(frase);
  if (/\?\s*$/.test(t)) return true;
  // "Já comprei a volta do dia 21, Azul às 19h": quem pergunta não dá a companhia e a hora.
  if (e.companhia !== "nao_dita" && e.comprados.some((x) => x.partida.includes("T"))) return false;
  return /^(e |ai |ei |oi |entao )*(eu )?(ja|sera que|tenho|to com)\b/.test(t);
}

/**
 * Responde uma frase: a IA consulta os dados (ferramentas), e o app confere o texto dela
 * (verdade.ts) ou o registro (decidir.ts). Nada é gravado aqui. As chamadas voltam sempre,
 * com o consumo, para o registro do gasto.
 */
export async function responder(
  apiKey: string,
  falado: Falado,
  c: Contexto,
  cliente: ClienteDaConversa = new Anthropic({ apiKey, maxRetries: 0 }),
): Promise<Respondido> {
  const chamadas: Chamada[] = [];
  const contas: ContaDeGastos[] = [];
  const fim = Date.now() + ESPERA_TOTAL_MS;
  const ditas = [...falado.conversa.map((x) => x.pessoa), falado.frase].join("\n");
  // Dentro de uma frase a conversa só cresce: a API confere o raciocínio contra o que veio antes.
  const mensagens: Anthropic.MessageParam[] = [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: JSON.stringify({ contexto: paraOModelo(c) }),
          cache_control: { type: "ephemeral" },
        },
        {
          type: "text",
          text: JSON.stringify({ conversa: falado.conversa, frase: falado.frase }),
        },
      ],
    },
  ];
  let correcoes = 0;
  /** O que falta exigir da IA: o registro que a frase pede. Uma vez só. */
  let registro: "ela decide" | "exigir" | "exigido" = "ela decide";
  let reprovada: { lida: RespostaDaIA; outraCoisa: boolean } | null = null;

  try {
    for (let passo = 0; passo < MAX_PASSOS; passo++) {
      const resta = fim - Date.now();
      if (resta < 2_000) return { ok: false, error: DEMOROU, chamadas };
      const chamada = novaChamada(passo > 0);
      chamadas.push(chamada);
      const r = await cliente.messages.create(
        {
          model: MODELO_DA_CONVERSA,
          max_tokens: 8000,
          system: INSTRUCOES,
          tools: FERRAMENTAS,
          messages: mensagens,
          cache_control: { type: "ephemeral" },
          output_config: { format: FORMATO, effort: ESFORCO },
          ...(registro === "exigir" ? { tool_choice: { type: "tool", name: "registrar" } } : {}),
        },
        { timeout: Math.min(ESPERA_POR_PASSO_MS, resta) },
      );
      anotarConsumo(chamada, r);
      if (registro === "exigir") registro = "exigido";
      mensagens.push({ role: "assistant", content: r.content });

      if (r.stop_reason === "tool_use") {
        chamada.resultado = "ok";
        const pedidos = r.content.filter((b) => b.type === "tool_use");
        const registros = pedidos.filter((p) => p.name === "registrar");
        const contados = registros
          .flatMap((p) => registroSchema.safeParse(p.input).data?.pedidos ?? [])
          .filter((x) => !pareceSoPergunta(falado.frase, x));
        if (contados.length)
          return {
            ok: true,
            ...decidirPedidos(falado.frase, contados, c, falado.antes),
            chamadas,
          };
        mensagens.push({
          role: "user",
          content: pedidos.map((p) => resultado(p, c, contas)),
        });
        continue;
      }

      const lida = r.stop_reason === "end_turn" ? lerResposta(r) : undefined;
      if (!lida) {
        chamada.resultado = "invalido";
        return { ok: false, error: NAO_DEU, chamadas };
      }
      chamada.resultado = "ok";
      const mostrado = mostrar(lida.mostrar, c, contas, falado.frase);
      const doPedido = conferirPedido(falado.frase, lida.texto, mostrado, c);
      const problemas = [...conferirTexto(lida.texto, mostrado, ditas, c.hoje), ...doPedido];
      // "LATAM às 19h ou Azul às 21h. Qual você cancelou?", com as duas à mostra, já ajuda.
      const perguntaQual = /\?\s*$/.test(lida.texto) && mostrado.blocos.length > 1;
      if (
        registro === "ela decide" &&
        pedeRegistro(falado.frase) &&
        (problemas.length || !perguntaQual)
      ) {
        registro = "exigir";
        mensagens.push({ role: "user", content: FALTOU_REGISTRAR });
        continue;
      }
      if (!problemas.length)
        return { ok: true, acao: "perguntar", decisao: emDecisao(lida, mostrado), chamadas };
      if (correcoes === MAX_CORRECOES) {
        reprovada = { lida, outraCoisa: doPedido.length > 0 };
        break;
      }
      correcoes += 1;
      mensagens.push({
        role: "user",
        content: `O app não mostrou essa resposta à pessoa. ${problemas.join(" ")} Responda de novo.`,
      });
    }
  } catch (error) {
    const semResposta = error instanceof Anthropic.APIConnectionError;
    const ultima = chamadas.at(-1);
    if (semResposta && ultima) estimarConsumo(ultima, mensagens);
    return { ok: false, error: semResposta ? DEMOROU : mensagemDeErro(error), chamadas };
  }

  // O texto não passou nem corrigido: os cartões, que são do app, ainda valem.
  const mostrado = reprovada && mostrar(reprovada.lida.mostrar, c, contas, falado.frase);
  if (!reprovada || !mostrado?.blocos.length) return { ok: false, error: NAO_DEU, chamadas };
  return {
    ok: true,
    acao: "perguntar",
    decisao: emDecisao(
      {
        ...reprovada.lida,
        texto: reprovada.outraCoisa ? "Não achei bem assim. Veja se é isto:" : "Veja o que achei:",
      },
      mostrado,
    ),
    chamadas,
  };
}

const novaChamada = (reforco: boolean): Chamada => ({
  modelo: MODELO_DA_CONVERSA,
  reforco,
  resultado: "erro",
  motivoParada: null,
  tokensEntrada: 0,
  tokensSaida: 0,
  tokensCacheLeitura: 0,
  tokensCacheEscrita: 0,
});

function anotarConsumo(chamada: Chamada, r: Anthropic.Message) {
  chamada.motivoParada = r.stop_reason ?? null;
  chamada.tokensEntrada = r.usage.input_tokens;
  chamada.tokensSaida = r.usage.output_tokens;
  chamada.tokensCacheLeitura = r.usage.cache_read_input_tokens ?? 0;
  chamada.tokensCacheEscrita = r.usage.cache_creation_input_tokens ?? 0;
}

/**
 * A API pode cobrar uma chamada que o app desistiu de esperar: conta para o teto do dia um
 * valor por cima (uns 3 caracteres por token e uma resposta longa), nunca zero.
 */
function estimarConsumo(chamada: Chamada, mensagens: Anthropic.MessageParam[]) {
  const enviado = JSON.stringify([INSTRUCOES, FERRAMENTAS, mensagens]).length;
  chamada.tokensEntrada = Math.ceil(enviado / 3);
  chamada.tokensSaida = 4000;
}

function lerResposta(r: Anthropic.Message): RespostaDaIA | undefined {
  const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return respostaSchema.safeParse(JSON.parse(texto)).data;
  } catch {
    return undefined;
  }
}

/** A resposta de uma ferramenta de consulta, ou por que ela não serviu. */
function resultado(
  p: Anthropic.ToolUseBlock,
  c: Contexto,
  contas: ContaDeGastos[],
): Anthropic.ToolResultBlockParam {
  const devolver = (conteudo: object, erro = false): Anthropic.ToolResultBlockParam => ({
    type: "tool_result",
    tool_use_id: p.id,
    content: JSON.stringify(conteudo),
    ...(erro ? { is_error: true } : {}),
  });
  if (p.name === "buscar_viagens") {
    const pedido = buscaSchema.safeParse(p.input);
    if (pedido.success) return devolver(buscarViagens(pedido.data, c));
  }
  if (p.name === "somar_gastos") {
    const pedido = gastosSchema.safeParse(p.input);
    if (pedido.success) {
      const conta = somarGastos(pedido.data, c, `g${contas.length + 1}`);
      if ("erro" in conta) return devolver(conta, true);
      contas.push(conta);
      return devolver(conta.paraAIA);
    }
  }
  if (p.name === "registrar")
    return devolver(
      { erro: "Isto é uma pergunta, não um registro: responda com os dados do contexto." },
      true,
    );
  return devolver({ erro: "Pedido fora do formato." }, true);
}

function emDecisao(r: RespostaDaIA, m: ReturnType<typeof mostrar>): Decisao {
  const texto = r.texto.trim();
  const passagens = [...new Set(m.passagens)];
  const link =
    r.tela !== "nenhuma"
      ? TELAS[r.tela]
      : passagens.length === 1 && m.blocos.length === 1
        ? { href: `/app/passagens/${passagens[0]}`, nome: "Abrir passagem" }
        : undefined;
  // Sem cartão e com "?", é uma pergunta: a tela espera a resposta.
  if (!m.blocos.length && texto.endsWith("?")) return { tipo: "pergunta", texto };
  return { tipo: "resposta", texto, blocos: m.blocos, link };
}
