/**
 * O plano: vários pedidos num cartão só, com um botão (exemplos 1 a 15 da tabela aprovada
 * pelo dono em 25/12/2026). Aqui, o formato do que vai para a tela e volta no toque; quem monta
 * é plano.ts, quem confere no toque é conferir-item.ts e quem grava é fazer-plano.ts.
 */
import { z } from "zod";
import { draftSchema } from "@/lib/trips/draft";
import { semUsoSchema } from "@/lib/trips/sem-uso";
import { emTexto, type Bloco } from "./blocos";

/** Quantos itens cabem num plano (exemplo 6). */
export const MAX_ITENS = 12;

const uuid = z.uuid();
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const quais = z
  .array(z.enum(["ida", "volta"]))
  .min(1)
  .max(2);
const cidade = z.string().trim().min(1).max(80);
const trechos = z
  .array(z.object({ de: cidade, para: cidade, dia: z.iso.date() }))
  .min(1)
  .max(2);

/** O que um item grava. `semana` é o primeiro dia dela. */
export const acaoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("nao_viajo"), semana: z.iso.date(), quais }),
  z.object({ tipo: z.literal("volto"), semana: z.iso.date(), quais }),
  z.object({ tipo: z.literal("uso"), flightId: uuid, valor: semUsoSchema.nullable() }),
  z.object({
    tipo: z.literal("alvo"),
    id: uuid,
    cents: z.number().int().positive().max(10_000_000),
  }),
  z.object({
    tipo: z.literal("monitorar"),
    qual: z.enum(["ida", "volta"]),
    /** O alvo que o cartão mostra. */
    cents: z.number().int().positive().max(10_000_000),
    dias: z
      .array(
        z
          .object({ dia: z.iso.date(), from: hora, to: hora })
          .refine((x) => x.from <= x.to, "Horário trocado"),
      )
      .min(1)
      .max(14),
  }),
  z.object({ tipo: z.literal("checkin"), flightId: uuid }),
  z.object({ tipo: z.literal("compra"), rascunho: draftSchema }),
  z.object({ tipo: z.literal("cancelamento"), bookingId: uuid }),
]);
export type Acao = z.infer<typeof acaoSchema>;

/** Como voltar atrás num item já feito (exemplos 13 e 14). */
export const voltaSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("marcas"), trechos }),
  z.object({ tipo: z.literal("desmarcadas"), trechos }),
  z.object({
    tipo: z.literal("uso"),
    flightId: uuid,
    antes: semUsoSchema.nullable(),
    pus: semUsoSchema.nullable(),
  }),
  z.object({
    tipo: z.literal("alvo"),
    id: uuid,
    antes: z.number().int().positive(),
    pus: z.number().int().positive(),
  }),
  z.object({ tipo: z.literal("desligar"), id: uuid }),
  z.object({ tipo: z.literal("checkin"), flightId: uuid }),
  z.object({ tipo: z.literal("cancelamento"), bookingId: uuid }),
]);
export type Volta = z.infer<typeof voltaSchema>;

const escrito = {
  titulo: z.string().max(200),
  detalhe: z.string().max(300),
};
export const itemSchema = z.object({
  ...escrito,
  /** O valor grande à direita: "R$ 250". */
  valor: z.string().max(40).optional(),
  /** O dia que põe o item na ordem; o alvo não tem. */
  dia: z.iso.date().optional(),
  faz: acaoSchema,
  /** Numa nova tentativa: como desfazer o que talvez já tenha sido gravado. */
  volta: voltaSchema.optional(),
});
export type ItemDoPlano = z.infer<typeof itemSchema>;

/** Mais de uma opção serve: a pessoa toca numa, e o resto do plano não espera (exemplo 8). */
export const duvidaSchema = z.object({
  pergunta: z.string().max(200),
  opcoes: z
    .array(z.object({ rotulo: z.string().max(120), item: itemSchema }))
    .min(2)
    .max(6),
});
export type Duvida = z.infer<typeof duvidaSchema>;

export const linhaSchema = z.object({
  ...escrito,
  valor: itemSchema.shape.valor,
  estado: z.enum(["feito", "falhou", "fora", "incerto"]),
});
/** Uma linha do resultado; "fora": não era mais o caso, ou ela não escolheu. */
export type Linha = z.infer<typeof linhaSchema>;

/** O que o botão manda de volta. */
export const planoSchema = z.object({
  itens: z.array(itemSchema).max(MAX_ITENS + 6),
  duvidas: z.array(duvidaSchema).max(6),
  /** O que já tinha sido feito, quando é uma nova tentativa; `salva`: a passagem criada. */
  feitos: z
    .array(z.object({ linha: linhaSchema, volta: voltaSchema.optional(), salva: uuid.optional() }))
    .max(40),
  /** Nova tentativa: vão todos os itens, sem caixas. */
  deNovo: z.boolean().optional(),
  /** A vez da conversa em que o cartão nasceu: separa um toque dobrado de uma nova tentativa. */
  vez: z.number().int().optional(),
});
export type PlanoDoBotao = z.infer<typeof planoSchema>;

/** O que o botão Desfazer manda de volta. */
export const desfazerPlanoSchema = z
  .array(z.object({ titulo: z.string().max(200), volta: voltaSchema }))
  .min(1)
  .max(40);

/** O cartão com o botão. */
export interface Plano {
  texto: string;
  itens: ItemDoPlano[];
  duvidas: Duvida[];
  /** O que já está como ela pediu: aparece sem caixa. */
  fora: { titulo: string; detalhe: string }[];
  /** Avisos, o que ficou de fora e o que fica com ela ("Comprar é com você"). */
  blocos: Bloco[];
}

/** O plano em palavras, para a memória da conversa e para a prova. */
export function planoEmLinhas(p: Pick<Plano, "itens" | "duvidas" | "fora" | "blocos">): string[] {
  return [
    ...p.itens.map((i) => [i.titulo, i.detalhe, i.valor].filter(Boolean).join(". ")),
    ...p.duvidas.map((d) => `${d.pergunta} ${d.opcoes.map((o) => o.rotulo).join("; ou ")}`),
    ...p.fora.map((f) => `${f.titulo}: ${f.detalhe}`),
    ...p.blocos.map((b) => emTexto(b, false)),
  ];
}
