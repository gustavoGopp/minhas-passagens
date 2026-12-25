import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { mensagemDeErro, type Chamada } from "@/lib/extract/extract";
import { paraOModelo, type Contexto } from "./contexto";
import { entendidoSchema, type Entendido } from "./schema";

/** O modelo mais barato (decisão do dono de 24/12: menos de R$ 1 por mês em uso normal). */
export const MODELO_DA_CONVERSA = "claude-haiku-5-5";
/** A pessoa está esperando: passou disso, melhor dizer que não deu. */
const ESPERA_MS = 25_000;

const SYSTEM = `Você entende o que uma pessoa pede a um app de passagens aéreas e de ônibus, em português do Brasil. A frase pode ter sido ditada, com erros de ditado. Você só classifica o pedido e aponta itens do contexto; o app confere e faz.

Ações:
- nao_viajo: a pessoa não vai viajar numa semana da rotina. Preencha semana (o código da semana que contém o dia dito, ou a que ela descreveu) e trechos: "ida", "volta" ou "os_dois". Sem dizer qual trecho, "os_dois".
- vou_viajar: desfaz um "não viajo" de uma semana. Mesmos campos.
- ver_viagens: pergunta sobre viagens marcadas (próximo voo, horário, código, quando volta). Em viagens, os códigos que respondem, em ordem; para "próximo voo", só o primeiro voo. Se nenhuma responde, lista vazia.
- ver_gastos: quanto gastou. Em periodo, YYYY-MM ou YYYY. Mês sem ano é o mais recente que já começou.
- checkin_feito: a pessoa já fez o check-in. Em viagens, o voo, só se ela disse qual; senão, vazio.
- comprei: a pessoa já comprou uma passagem. Preencha comprados, companhia, valor, milhas, localizador e vendedor só com o que foi dito.
- cancelei: a própria pessoa já cancelou uma viagem. Em viagens, a viagem cancelada; se mais de uma combina com a frase, todas.
- cancelaram_voo: a companhia (ou a empresa de ônibus) cancelou a viagem: "cancelaram meu voo", "meu voo foi cancelado". Em viagens, a viagem, só se ela disse qual; senão, vazio.
- voo_atrasou: a companhia atrasou ou mudou a viagem de horário. Em viagens, como acima. O tempo de atraso o app lê da frase.
- preco_alvo: quer aviso quando o preço ficar abaixo de um valor, ou mudar o preço-alvo. Em monitores, os códigos dos trechos ditos; sem dizer o trecho, todos os da rotina. Em valor, os reais.
- fora_do_alcance: pede para comprar, reservar, pagar, apagar, cancelar ou remarcar na companhia, ou algo que não está nesta lista. Em tela, a tela do app que mais ajuda, ou "nenhuma".
- perguntar: falta uma informação sem a qual não dá para escolher, ou a frase tem dois pedidos (peça um de cada vez). Em pergunta, uma pergunta curta, terminada em "?".
- nao_entendi: a frase não faz sentido.

Regras:
- Diferencie o que já aconteceu ("comprei", "cancelei") do que ela quer que o app faça ("compra", "cancela").
- Para achar datas, consulte calendario; não faça a conta de cabeça. "Dia 14" sem mês é o próximo dia 14.
- "Ida" e "volta" são as de rotina, no contexto.
- Em comprados, use códigos de aeroporto: Santos Dumont SDU, Galeão GIG, Congonhas CGH, Guarulhos GRU, Viracopos VCP. Se a pessoa não disse a rota, use a da rotina que combina com o dia; se nenhuma combina, use perguntar. Rio sem aeroporto é SDU e São Paulo sem aeroporto é CGH, também para ônibus.
- Companhia: Azul AD, Gol G3, LATAM LA, ônibus (Buser, rodoviária) BUS, outra OTHER, não dita nao_dita. Buser também vai em vendedor.
- Nunca invente hora, valor, companhia ou código: o que não foi dito fica vazio, nulo ou "nao_dita". Sem hora dita, partida leva só a data.
- Campos que a ação não usa ficam vazios, nulos, "nao_dito", "nao_dita" ou "nenhuma".
- Se vierem frases_anteriores e pergunta_do_app, a frase responde àquela pergunta: junte as duas para entender o pedido.`;

export interface Falado {
  frase: string;
  /** O que a pessoa disse antes e o que o app perguntou, se a frase é uma resposta. */
  antes?: { frase: string; pergunta: string };
}

export type ClienteDaConversa = Pick<Anthropic, "messages">;

export type Entendimento = ({ ok: true; data: Entendido } | { ok: false; error: string }) & {
  chamada: Chamada;
};

/** Uma chamada à IA por frase, sem repetir sozinha: o que falha a pessoa manda de novo. */
export async function entender(
  apiKey: string,
  falado: Falado,
  contexto: Contexto,
  cliente: ClienteDaConversa = new Anthropic({ apiKey, maxRetries: 0, timeout: ESPERA_MS }),
): Promise<Entendimento> {
  const chamada: Chamada = {
    modelo: MODELO_DA_CONVERSA,
    reforco: false,
    resultado: "erro",
    motivoParada: null,
    tokensEntrada: 0,
    tokensSaida: 0,
    tokensCacheLeitura: 0,
    tokensCacheEscrita: 0,
  };
  try {
    const r = await cliente.messages.create({
      model: MODELO_DA_CONVERSA,
      max_tokens: 4000,
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            contexto: paraOModelo(contexto),
            ...(falado.antes
              ? {
                  frases_anteriores: falado.antes.frase,
                  pergunta_do_app: falado.antes.pergunta,
                }
              : {}),
            frase: falado.frase,
          }),
        },
      ],
      output_config: { format: zodOutputFormat(entendidoSchema), effort: "low" },
    });
    chamada.motivoParada = r.stop_reason ?? null;
    chamada.tokensEntrada = r.usage.input_tokens;
    chamada.tokensSaida = r.usage.output_tokens;
    chamada.tokensCacheLeitura = r.usage.cache_read_input_tokens ?? 0;
    chamada.tokensCacheEscrita = r.usage.cache_creation_input_tokens ?? 0;
    const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const lido =
      r.stop_reason === "end_turn" ? entendidoSchema.safeParse(emJson(texto)) : undefined;
    if (!lido?.success) {
      chamada.resultado = "invalido";
      return { ok: false, error: "Não consegui entender agora. Tente de novo.", chamada };
    }
    chamada.resultado = "ok";
    return { ok: true, data: lido.data, chamada };
  } catch (error) {
    const semResposta = error instanceof Anthropic.APIConnectionError;
    return {
      ok: false,
      error: semResposta ? "A IA demorou para responder. Tente de novo." : mensagemDeErro(error),
      chamada,
    };
  }
}

function emJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}
