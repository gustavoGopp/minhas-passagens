import { z } from "zod";

/**
 * O que a IA pode mandar ao app: consultar (buscar_viagens, somar_gastos), registrar algo que
 * a pessoa contou, ou responder. Ela aponta itens pelos códigos curtos do contexto (v1, s1.ida,
 * m1); quem confere, grava e escreve datas e valores é o app. Texto vazio e "nao_dito" querem
 * dizer "a pessoa não falou": quase sem campo nulo, porque a API limita quantos campos podem
 * ter mais de um tipo.
 */
const companhia = z.enum(["AD", "G3", "LA", "BUS", "OTHER", "nao_dita"]);

/** O registro: só o que o dono aprovou em 24/12; quem decide o que vale é decidir.ts. */
export const entendidoSchema = z.object({
  acao: z.enum([
    "nao_viajo",
    "vou_viajar",
    "checkin_feito",
    "comprei",
    "cancelei",
    "cancelaram_voo",
    "voo_atrasou",
    "preco_alvo",
  ]),
  viagens: z.array(z.string()).describe("Códigos de viagens do contexto, ex.: v1"),
  semana: z.string().describe("Código da semana do contexto, ex.: s2; vazio se não foi dita"),
  trechos: z.enum(["ida", "volta", "os_dois", "nao_dito"]),
  monitores: z.array(z.string()).describe("Códigos de monitores de preço, ex.: m1"),
  valor: z.number().nullable().describe("Valor em reais dito na frase; nulo se não foi dito"),
  milhas: z.number().nullable().describe("Milhas usadas na compra; nulo se não foi dito"),
  companhia,
  localizador: z.string(),
  vendedor: z.string(),
  comprados: z.array(
    z.object({
      origem: z.string().describe("Código IATA de 3 letras"),
      destino: z.string().describe("Código IATA de 3 letras"),
      partida: z.string().describe("Data e hora local YYYY-MM-DDTHH:mm; sem hora dita, só a data"),
      chegada: z.string().describe("YYYY-MM-DDTHH:mm, ou vazio"),
      numero: z.string().describe("Número do voo, ou vazio"),
    }),
  ),
});
export type Entendido = z.infer<typeof entendidoSchema>;

export const buscaSchema = z.object({
  de: z.string().describe("Primeiro dia da viagem, YYYY-MM-DD"),
  ate: z.string().describe("Último dia da viagem, YYYY-MM-DD"),
  situacao: z.enum(["todas", "valendo", "canceladas"]).describe("canceladas inclui as remarcadas"),
});
export type PedidoDeBusca = z.infer<typeof buscaSchema>;

export const gastosSchema = z.object({
  de: z.string().describe("Primeiro mês da compra, YYYY-MM"),
  ate: z.string().describe("Último mês da compra, YYYY-MM"),
  meio: z.enum(["tudo", "aviao", "onibus"]),
  companhia: z.enum(["todas", "AD", "G3", "LA"]),
});
export type PedidoDeGastos = z.infer<typeof gastosSchema>;

export const respostaSchema = z.object({
  texto: z.string().describe("Uma ou duas frases curtas em português, que respondem à pessoa"),
  mostrar: z.array(z.string()).describe("Códigos do que provar em cartões, em ordem; ou vazio"),
  tela: z.enum(["semanas", "precos", "calendario", "gastos", "creditos", "passagens", "nenhuma"]),
});
export type RespostaDaIA = z.infer<typeof respostaSchema>;

/** Maior frase aceita. */
export const MAX_FRASE = 400;
