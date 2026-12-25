"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { carregarContexto } from "@/lib/conversa/carregar";
import type { Bloco } from "@/lib/conversa/blocos";
import {
  antesQueVale,
  decidir,
  mesmoAssunto,
  type Decisao,
  type Link,
} from "@/lib/conversa/decidir";
import { entender, type Falado } from "@/lib/conversa/entender";
import { MAX_FRASE } from "@/lib/conversa/schema";
import { MENSAGEM_DO_TETO, registrarChamadas, reservarLeitura } from "@/lib/extract/consumo";
import { registrarFalha } from "@/lib/falhas";
import { getDecryptedKey } from "@/lib/integrations/repo";
import { mudarAlvo } from "@/lib/prices/repo";
import { reaisCurtos } from "@/lib/prices/lista";
import { apagarMarcas, gravarMarcas, lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import type { TrechoDaSemana } from "@/lib/semanas/sem-viagem";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { draftSchema, purchaseAfterFlight, rowsFromDraft } from "@/lib/trips/draft";
import { createTrip, getTrip, setCheckin, setTripStatus } from "@/lib/trips/repo";

const uuid = z.uuid();
const cidade = z.string().trim().min(1).max(80);
const trechosSchema = z
  .array(z.object({ de: cidade, para: cidade, dia: z.iso.date() }))
  .min(1)
  .max(2);
/** O que o botão Confirmar manda de volta; tudo é conferido de novo aqui. */
const confirmarSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("compra"), rascunho: draftSchema }),
  z.object({ tipo: z.literal("cancelamento"), bookingId: uuid }),
  z.object({ tipo: z.literal("checkin"), flightId: uuid }),
  z.object({ tipo: z.literal("desmarcar"), ids: z.array(uuid).min(1).max(10) }),
  z.object({
    tipo: z.literal("semana"),
    trechos: trechosSchema,
    soltar: z.array(uuid).max(50),
  }),
  z.object({
    tipo: z.literal("alvo"),
    ids: z.array(uuid).min(1).max(20),
    cents: z.number().int().positive().max(10_000_000),
  }),
]);
const desfazerSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("marcas"), ids: z.array(uuid).min(1).max(10) }),
  z.object({ tipo: z.literal("desmarcadas"), trechos: trechosSchema }),
  z.object({ tipo: z.literal("checkin"), flightId: uuid }),
  z.object({ tipo: z.literal("cancelamento"), bookingId: uuid }),
]);
const antesSchema = z.object({
  frase: z.string().max(1000),
  pergunta: z.string().max(400),
  /** O que a IA tinha entendido: a frase antiga só serve de prova para o mesmo pedido. */
  acao: z.string().max(40),
});

export interface EstadoDaConversa {
  /** Muda a cada resposta: a tela sabe que chegou uma nova, mesmo com o texto igual. */
  vez: number;
  /** O que a pessoa disse por último, para aparecer em cima da resposta. */
  frase?: string;
  texto?: string;
  blocos?: Bloco[];
  /** O app gravou: a tela mostra o sinal de feito. */
  feito?: boolean;
  link?: Link;
  erro?: string;
  /** Pronto para gravar, à espera do toque: vai em `dados` do botão. */
  confirmar?: { rotulo: string; dados: string };
  desfazer?: string;
  /** O app perguntou: a próxima frase é a resposta. */
  antes?: z.infer<typeof antesSchema>;
}

const atualizar = () => revalidatePath("/app", "layout");

/** Um formulário só: a frase, o Confirmar, o Desfazer e o "Não era isso". */
export async function conversarAction(
  anterior: EstadoDaConversa,
  fd: FormData,
): Promise<EstadoDaConversa> {
  const user = await getCurrentUser();
  const vez = anterior.vez + 1;
  const passo = String(fd.get("passo") ?? "");
  try {
    if (passo === "frase") return { vez, ...(await falar(user.id, anterior, fd)) };
    if (passo === "confirmar") return { vez, ...(await confirmar(user.id, lerDados(fd))) };
    if (passo === "desfazer") return { vez, ...(await desfazer(user.id, lerDados(fd))) };
    return { vez, texto: "Certo, não gravei nada." };
  } catch (e) {
    await registrarFalha("tela:conversa", e);
    return {
      vez,
      frase: anterior.frase,
      erro: "Não deu para concluir agora. Confira se gravou antes de tentar de novo.",
    };
  }
}

type Saida = Omit<EstadoDaConversa, "vez">;

function lerDados(fd: FormData): unknown {
  return JSON.parse(String(fd.get("dados") ?? ""));
}

async function falar(userId: string, anterior: EstadoDaConversa, fd: FormData): Promise<Saida> {
  const frase = String(fd.get("frase") ?? "").trim();
  // A pergunta em aberto continua valendo quando a frase vem vazia ou longa demais.
  const lido = antesSchema.safeParse(anterior.antes);
  const antes = lido.success ? lido.data : undefined;
  if (!frase) return { erro: "Escreva ou dite o que você precisa.", antes };
  if (frase.length > MAX_FRASE)
    return { erro: `Frase longa demais. Use até ${MAX_FRASE} letras.`, antes };
  const apiKey = await getDecryptedKey(userId, "anthropic");
  if (!apiKey)
    return {
      frase,
      erro: "Falta a chave da Anthropic.",
      link: { href: "/app/integracoes", nome: "Integrações" },
    };
  const contexto = await carregarContexto(userId, new Date().toISOString());
  // Divide com a leitura de e-mails o teto diário aprovado pelo dono (origem "envio").
  const reserva = await reservarLeitura(userId, "envio");
  if (reserva === null) return { frase, erro: MENSAGEM_DO_TETO };
  const falado: Falado = {
    frase,
    antes: antes && { frase: antes.frase, pergunta: antes.pergunta },
  };
  const r = await entender(apiKey, falado, contexto);
  await registrarChamadas(userId, "envio", [r.chamada], undefined, reserva);
  if (!r.ok) return { frase, erro: r.error, antes };
  const { acao } = r.data;
  const d = decidir(frase, r.data, contexto, antesQueVale(antes, acao));
  if (d.tipo === "pergunta")
    return {
      frase,
      texto: d.texto,
      antes: {
        frase: [mudouDeAssunto(antes?.acao, acao) ? "" : antes?.frase, frase]
          .filter(Boolean)
          .join(". ")
          .slice(-1000),
        pergunta: d.texto,
        acao,
      },
    };
  return { frase, ...(await fazer(userId, d)) };
}

/** Dois pedidos claros e diferentes: o primeiro ficou para trás. */
const mudouDeAssunto = (antes: string | undefined, agora: string) =>
  antes !== undefined &&
  !mesmoAssunto(antes, agora) &&
  ![antes, agora].some((a) => a === "perguntar" || a === "nao_entendi");

/** Faz o que vale na hora ("Não viajo", check-in) e prepara o que espera o toque. */
async function fazer(userId: string, d: Exclude<Decisao, { tipo: "pergunta" }>): Promise<Saida> {
  switch (d.tipo) {
    case "resposta":
      return { texto: d.texto, blocos: d.blocos, link: d.link };
    case "marcar":
      return { ...(await marcar(userId, d.trechos, d.soltar, d.texto)), blocos: d.blocos };
    case "desmarcar":
      return desmarcar(userId, d.ids, d.texto);
    case "confirmar-desmarcar":
      return pronto(d, "Confirmar", { tipo: "desmarcar", ids: d.ids });
    case "checkin":
      return { ...(await anotarCheckin(userId, d.flightId, d.texto)), blocos: d.blocos };
    case "confirmar-checkin":
      return pronto(d, "Confirmar", { tipo: "checkin", flightId: d.flightId });
    case "confirmar-semana":
      return pronto(d, "Confirmar", { tipo: "semana", trechos: d.trechos, soltar: d.soltar });
    case "confirmar-compra":
      return pronto(d, "Salvar", { tipo: "compra", rascunho: d.rascunho });
    case "confirmar-cancelamento":
      return pronto(d, "Confirmar", { tipo: "cancelamento", bookingId: d.bookingId });
    case "confirmar-alvo":
      return pronto(d, "Confirmar", { tipo: "alvo", ids: d.ids, cents: d.cents });
  }
}

const pronto = (
  d: { texto: string; blocos: Bloco[] },
  rotulo: string,
  dados: z.input<typeof confirmarSchema>,
): Saida => ({
  texto: d.texto,
  blocos: d.blocos,
  confirmar: { rotulo, dados: JSON.stringify(dados) },
});

async function desmarcar(userId: string, ids: string[], texto: string): Promise<Saida> {
  const client = await createSupabaseServerClient();
  const trechos = (await lerMarcas(client, userId))
    .filter((m) => ids.includes(m.id))
    .map(({ de, para, dia }) => ({ de, para, dia }));
  await apagarMarcas(client, userId, ids);
  atualizar();
  return {
    feito: true,
    texto,
    desfazer: trechos.length ? JSON.stringify({ tipo: "desmarcadas", trechos }) : undefined,
  };
}

async function anotarCheckin(userId: string, flightId: string, texto: string): Promise<Saida> {
  await setCheckin(userId, flightId, true);
  atualizar();
  return { feito: true, texto, desfazer: JSON.stringify({ tipo: "checkin", flightId }) };
}

async function marcar(
  userId: string,
  trechos: TrechoDaSemana[],
  soltar: string[],
  texto: string,
): Promise<Saida> {
  const client = await createSupabaseServerClient();
  await apagarMarcas(client, userId, soltar);
  await gravarMarcas(client, userId, trechos);
  const marcas = await lerMarcas(client, userId);
  const ids = marcas
    .filter((m) => trechos.some((t) => t.de === m.de && t.para === m.para && t.dia === m.dia))
    .map((m) => m.id);
  atualizar();
  return { feito: true, texto, desfazer: JSON.stringify({ tipo: "marcas", ids }) };
}

async function confirmar(userId: string, dados: unknown): Promise<Saida> {
  const c = confirmarSchema.parse(dados);
  switch (c.tipo) {
    case "compra": {
      if (purchaseAfterFlight(c.rascunho))
        return { erro: "A compra não pode ser depois do voo. Diga de novo, com o dia e o mês." };
      // Aqui só se cria: editar uma passagem é na tela dela.
      const id = await createTrip(userId, rowsFromDraft({ ...c.rascunho, id: undefined }));
      atualizar();
      return {
        feito: true,
        texto: "Passagem salva.",
        link: { href: `/app/passagens/${id}`, nome: "Abrir passagem" },
      };
    }
    case "cancelamento": {
      if (!(await getTrip(userId, c.bookingId))) return { erro: "Não achei essa passagem." };
      await setTripStatus(userId, c.bookingId, "cancelled");
      atualizar();
      return {
        feito: true,
        texto: "Marquei como cancelada.",
        link: { href: `/app/passagens/${c.bookingId}`, nome: "Abrir passagem" },
        desfazer: JSON.stringify({ tipo: "cancelamento", bookingId: c.bookingId }),
      };
    }
    case "checkin":
      return anotarCheckin(userId, c.flightId, "Anotei o check-in feito.");
    case "desmarcar":
      return desmarcar(userId, c.ids, "Desmarquei. Volto a cobrar e a avisar preço.");
    case "semana":
      return marcar(
        userId,
        c.trechos,
        c.soltar,
        "Marquei que você não viaja nessa semana. Não cobro nem aviso preço.",
      );
    case "alvo": {
      if (!(await mudarAlvo(userId, c.ids, c.cents))) return { erro: "Não achei esse monitor." };
      atualizar();
      return {
        feito: true,
        texto: `Pronto: aviso quando ficar em até ${reaisCurtos(c.cents)}.`,
        link: { href: "/app/monitor", nome: "Preços" },
      };
    }
  }
}

async function desfazer(userId: string, dados: unknown): Promise<Saida> {
  const d = desfazerSchema.parse(dados);
  if (d.tipo === "marcas") await apagarMarcas(await createSupabaseServerClient(), userId, d.ids);
  else if (d.tipo === "desmarcadas")
    await gravarMarcas(await createSupabaseServerClient(), userId, d.trechos);
  else if (d.tipo === "checkin") await setCheckin(userId, d.flightId, false);
  else await setTripStatus(userId, d.bookingId, "active");
  atualizar();
  return { feito: true, texto: "Desfeito." };
}
