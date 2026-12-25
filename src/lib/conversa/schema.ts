import { z } from "zod";

/**
 * O que a IA pode mandar ao app: consultar (buscar_viagens, somar_gastos), registrar algo que
 * a pessoa contou, ou responder. Ela aponta itens pelos códigos curtos do contexto (v1, s1.ida,
 * m1); quem confere, grava e escreve datas e valores é o app. Texto vazio e "nao_dito" querem
 * dizer "a pessoa não falou": quase sem campo nulo, porque a API limita quantos campos podem
 * ter mais de um tipo.
 */
const companhia = z.enum(["AD", "G3", "LA", "BUS", "OTHER", "nao_dita"]);

const comprados = z.array(
  z.object({
    origem: z.string().describe("Código IATA de 3 letras"),
    destino: z.string().describe("Código IATA de 3 letras"),
    partida: z.string().describe("Data e hora local YYYY-MM-DDTHH:mm; sem hora dita, só a data"),
    chegada: z.string().describe("YYYY-MM-DDTHH:mm, ou vazio"),
    numero: z.string().describe("Número do voo, ou vazio"),
  }),
);
/** O que decidir.ts trata, um por vez; as outras ações só existem num plano (plano.ts). */
const DE_UM_EM_UM = [
  "nao_viajo",
  "vou_viajar",
  "checkin_feito",
  "comprei",
  "cancelei",
  "cancelaram_voo",
  "voo_atrasou",
  "preco_alvo",
] as const;
/** O que ela pode pedir e o app nunca faz: fica com a pessoa. */
export const PROIBIDOS = ["comprar", "pagar", "apagar", "cancelar", "outro"] as const;

/**
 * Um pedido, como a IA o entrega: só o que o dono aprovou em 24 e 25/12; quem decide o que
 * vale são decidir.ts e plano.ts.
 */
const pedidoSchema = z.object({
  acao: z.enum([...DE_UM_EM_UM, "nao_vou_usar", "vou_usar", "ligar_monitor", "nao_faco"]),
  palavras: z.string().describe("A parte da frase que pede isto, copiada como foi dita"),
  viagens: z.array(z.string()).describe("Códigos de viagens do contexto, ex.: v1"),
  semanas: z
    .array(z.string())
    .describe("Códigos do contexto: s2 é a semana inteira; s2.ida ou s2.volta, um trecho só"),
  monitores: z.array(z.string()).describe("Códigos de monitores de preço, ex.: m1"),
  valor: z.number().nullable().describe("Valor em reais dito na frase; nulo se não foi dito"),
  milhas: z.number().nullable().describe("Milhas usadas na compra; nulo se não foi dito"),
  companhia,
  localizador: z.string(),
  vendedor: z.string(),
  comprados,
  de_outro_jeito: z
    .boolean()
    .describe("Só em nao_vou_usar: ela disse que ainda vai, de outro jeito"),
  proibido: z.enum([...PROIBIDOS, "nenhum"]).describe("Só em nao_faco: o que ela pediu"),
});
export type PedidoDaIA = z.infer<typeof pedidoSchema>;
export const registroSchema = z.object({
  pedidos: z.array(pedidoSchema).describe("Tudo o que a frase pede ou conta, na ordem dita"),
});

/** Um pedido depois de aberto: uma semana de cada vez. */
export const entendidoSchema = pedidoSchema
  .omit({ semanas: true, palavras: true, de_outro_jeito: true, proibido: true })
  .extend({
    acao: z.enum(DE_UM_EM_UM),
    semana: z.string(),
    trechos: z.enum(["ida", "volta", "os_dois", "nao_dito"]),
  });
export type Entendido = z.infer<typeof entendidoSchema>;

/** "s2" e "s3.volta" viram a semana e o trecho; a mesma semana com ida e volta é uma só. */
export function semanasDoPedido(codigos: string[]): Pick<Entendido, "semana" | "trechos">[] {
  const lidas = new Map<string, Entendido["trechos"]>();
  for (const codigo of codigos) {
    const [semana, qual] = codigo.trim().toLowerCase().split(".");
    const trechos = qual === "ida" || qual === "volta" ? qual : "os_dois";
    const antes = lidas.get(semana);
    lidas.set(semana, antes && antes !== trechos ? "os_dois" : trechos);
  }
  return [...lidas].map(([semana, trechos]) => ({ semana, trechos }));
}

/** O pedido para decidir.ts, um por semana; vazio se a ação só existe num plano. */
export function abrir(p: PedidoDaIA): Entendido[] {
  const semanas = semanasDoPedido(p.semanas);
  return (semanas.length ? semanas : [{ semana: "", trechos: "nao_dito" as const }]).flatMap(
    (s) => entendidoSchema.safeParse({ ...p, ...s }).data ?? [],
  );
}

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
