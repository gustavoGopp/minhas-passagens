import { z } from "zod";

/**
 * O que a IA devolve ao ler uma frase da pessoa. Ela só escolhe a ação e aponta itens
 * pelos códigos curtos do contexto (v1, s1, m1); quem confere e grava é o app
 * (decidir.ts). Texto vazio e "nao_dito" querem dizer "a pessoa não falou": quase sem
 * campo nulo, porque a API limita quantos campos podem ter mais de um tipo.
 */
export const entendidoSchema = z.object({
  acao: z.enum([
    "nao_viajo",
    "vou_viajar",
    "ver_viagens",
    "ver_gastos",
    "checkin_feito",
    "comprei",
    "cancelei",
    "cancelaram_voo",
    "voo_atrasou",
    "preco_alvo",
    "perguntar",
    "fora_do_alcance",
    "nao_entendi",
  ]),
  viagens: z.array(z.string()).describe("Códigos de viagens do contexto, ex.: v1"),
  semana: z.string().describe("Código da semana do contexto, ex.: s2; vazio se não foi dita"),
  trechos: z.enum(["ida", "volta", "os_dois", "nao_dito"]),
  monitores: z.array(z.string()).describe("Códigos de monitores de preço, ex.: m1"),
  periodo: z.string().describe("Para gastos: YYYY-MM (mês) ou YYYY (ano); senão, vazio"),
  valor: z.number().nullable().describe("Valor em reais dito na frase; nulo se não foi dito"),
  milhas: z.number().nullable().describe("Milhas usadas na compra; nulo se não foi dito"),
  companhia: z.enum(["AD", "G3", "LA", "BUS", "OTHER", "nao_dita"]),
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
  tela: z.enum(["semanas", "precos", "calendario", "gastos", "creditos", "passagens", "nenhuma"]),
  pergunta: z.string().describe("Só para a ação perguntar: uma pergunta curta em português"),
});

export type Entendido = z.infer<typeof entendidoSchema>;

/** Maior frase aceita. */
export const MAX_FRASE = 400;
