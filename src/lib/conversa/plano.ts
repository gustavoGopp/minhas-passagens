/**
 * Dos pedidos que a IA separou ao plano: um cartão, um botão (exemplos 1 a 9 e 16 a 20 da
 * tabela aprovada pelo dono em 25/12/2026, em plano.test.ts). Um pedido só, claro, segue por
 * decidir.ts, como antes. A IA aponta; as datas, os preços e o que está comprado são do app, e
 * cada pedido é conferido com as palavras da pessoa que o pedem. Lógica pura.
 */
import { addDays } from "@/lib/holidays/dates";
import { nota, type Bloco } from "./blocos";
import type { Contexto } from "./contexto";
import { combinaComODia, oQueDisse, simples, type Dito } from "./datas-da-frase";
import { antesQueVale, decidir, lerSemana, type Decisao } from "./decidir";
import { falaDeTodos, juntar, parteDe, type Parte, type Pedido } from "./partes";
import { MAX_ITENS, type ItemDoPlano } from "./plano-tipos";
import { abrir, type PedidoDaIA } from "./schema";
import { diasTirados } from "./vigiar";

const MENOS = /\b(?:menos|exceto|fora|tirando|so nao|com excecao d[aeo])\b/;
/** Só onde "menos" tira uma data: em "250 a menos" ele fala de dinheiro. */
const COM_EXCECAO = ["nao_viajo", "ligar_monitor", "nao_vou_usar"];

/** As palavras que pedem isto; se a IA não as copiou da frase, vale a frase inteira. */
function prepararPedido(
  p: PedidoDaIA,
  frase: string,
  sozinho: boolean,
  antes: { frase: string; acao: string } | undefined,
  c: Contexto,
): Pedido {
  const dela = simples(p.palavras).trim();
  const inteira = simples(frase);
  const pedaco = !sozinho && dela && inteira.includes(dela) ? p.palavras : frase;
  const t = simples(pedaco);
  const corte = COM_EXCECAO.includes(p.acao) ? t.search(MENOS) : -1;
  const principal = corte > 0 ? t.slice(0, corte) : pedaco;
  const menos = corte > 0 ? t.slice(corte) : "";
  const vale = antesQueVale(antes, p.acao);
  return {
    p,
    frase: principal,
    antes: vale,
    dito: oQueDisse(principal, vale, c.hoje),
    tirado: diasTirados(menos, oQueDisse(menos, "", c.hoje), c),
  };
}

const chave = (i: ItemDoPlano) => JSON.stringify(i.faz);

const seguintes = (de: string, n: number) => Array.from({ length: n }, (_, i) => addDays(de, i));

/** Datas que ela disse e nenhum pedido atendeu: a IA pode ter esquecido uma parte. */
function esquecidas(
  frase: string,
  pedidos: { pedido: Pedido; parte: Parte }[],
  c: Contexto,
): Bloco[] {
  const casa = (x: Dito["datas"][number], dia: string) =>
    combinaComODia({ ...oQueDisse("", "", c.hoje), datas: [x] }, [dia], [], "algum");
  const daSemana = (dia: string) => {
    const s = c.semanas?.find((y) => y.inicio <= dia && dia <= y.fim);
    return s ? seguintes(s.inicio, 7) : [dia];
  };
  const dias = pedidos.flatMap(({ pedido, parte }) => [
    ...[...(parte.itens ?? []), ...(parte.duvidas ?? []).flatMap((d) => d.opcoes[0].item)].flatMap(
      (i) => (i.dia ? daSemana(i.dia) : []),
    ),
    ...seguintes(c.hoje, 366).filter(pedido.tirado),
  ]);
  if (!dias.length) return [];
  // O que virou resposta, pergunta ou "já está assim" também foi atendido.
  const respondidas = pedidos.flatMap(({ pedido, parte }) =>
    parte.texto || parte.pergunta || parte.fora?.length ? pedido.dito.datas : [],
  );
  const soltas = oQueDisse(frase, "", c.hoje).datas.filter(
    (x) =>
      !dias.some((dia) => casa(x, dia)) &&
      !respondidas.some((y) => y.dia === x.dia && y.mes === x.mes),
  );
  if (!soltas.length) return [];
  const dois = (n: number) => String(n).padStart(2, "0");
  const nomes = soltas.map((x) => (x.mes ? `${dois(x.dia)}/${dois(x.mes)}` : `dia ${x.dia}`));
  return [nota(`Você falou também de ${nomes.join(" e de ")}: isso não está aqui. Peça de novo.`)];
}

/** Um pedido só que decidir.ts resolve sozinho, na hora ou com o cartão de sempre. */
function umSo(
  p: PedidoDaIA,
  frase: string,
  antes: Parameters<typeof antesQueVale>[0],
  c: Contexto,
) {
  const abertos = abrir(p);
  if (abertos.length !== 1) return null;
  const [e] = abertos;
  const d = decidir(frase, e, c, antesQueVale(antes, e.acao));
  // Trecho comprado em semana de "não viajo" é "não vou usar", e isso sempre espera o toque.
  if (e.acao === "nao_viajo" && d.tipo !== "pergunta" && c.semanas) {
    const lida = lerSemana(oQueDisse(frase, antesQueVale(antes, e.acao), c.hoje), e, c);
    if (
      "s" in lida &&
      lida.quais.some((q) => {
        const x = lida.s[q];
        return x?.tipo === "comprada" && !x.passou;
      })
    )
      return null;
  }
  if (e.acao === "preco_alvo") {
    if (d.tipo === "confirmar-alvo" && (d.ids.length > 1 || falaDeTodos(frase))) return null;
    const m = d.tipo === "confirmar-alvo" && c.monitores.find((x) => x.id === d.ids[0]);
    if (m && m.target_cents === d.cents) return null;
  }
  // Com exceção ("menos a semana do dia 21"), a semana única também passa pelo plano.
  if (e.acao === "nao_viajo" && MENOS.test(simples(frase))) return null;
  return d;
}

/** O que o app faz com tudo o que a IA separou da frase. */
export function decidirPedidos(
  frase: string,
  pedidos: PedidoDaIA[],
  c: Contexto,
  antes?: { frase: string; acao: string },
): { decisao: Decisao; acao: string } {
  const acao = pedidos[0]?.acao ?? "perguntar";
  const sozinho = pedidos.length === 1;
  const simplesmente = sozinho ? umSo(pedidos[0], frase, antes, c) : null;
  if (simplesmente) return { decisao: simplesmente, acao };

  const preparados = pedidos.map((p) => prepararPedido(p, frase, sozinho, antes, c));
  const partes = preparados.map((p) => parteDe(p, c));
  const vistos = new Set<string>();
  const itens = partes
    .flatMap((x) => x.itens ?? [])
    .filter((i) => !vistos.has(chave(i)) && vistos.add(chave(i)))
    // Por data; o que não tem data (os alvos) fica no fim.
    .sort((a, b) => (a.dia ?? "9").localeCompare(b.dia ?? "9"));
  const duvidas = partes.flatMap((x) => x.duvidas ?? []).slice(0, 6);
  const perguntas = [...new Set(partes.flatMap((x) => x.pergunta ?? []))];
  if (!itens.length && !duvidas.length) {
    const junta = juntar(partes);
    if (!junta.texto && !junta.fora?.length)
      return {
        acao,
        decisao: {
          tipo: "pergunta",
          texto: perguntas[0] ?? "Não entendi bem. Diga uma coisa de cada vez, com o dia e o mês.",
        },
      };
    return {
      acao,
      decisao: {
        tipo: "resposta",
        texto: junta.texto ?? "Já está como você pediu:",
        blocos: [
          ...(junta.fora ?? []).map((f) => nota(`${f.titulo}: ${f.detalhe}.`)),
          ...(junta.blocos ?? []),
          ...perguntas.map((q) => nota(`Faltou saber: ${q}`)),
        ],
        link: junta.link,
      },
    };
  }
  const cabem = itens.slice(0, MAX_ITENS);
  const sobra = itens.length - cabem.length;
  return {
    acao,
    decisao: {
      tipo: "plano",
      texto: "Posso fazer isto:",
      itens: cabem,
      duvidas,
      fora: partes.flatMap((x) => x.fora ?? []),
      blocos: [
        ...(sobra
          ? [nota(`Ficaram ${sobra} de fora: faço até ${MAX_ITENS} por vez. Peça o resto depois.`)]
          : []),
        ...perguntas.map((q) => nota(`Faltou saber: ${q}`)),
        ...esquecidas(
          frase,
          preparados.map((pedido, i) => ({ pedido, parte: partes[i] })),
          c,
        ),
        ...partes.flatMap((x) => [
          ...(x.texto && !x.itens?.length ? [nota(x.texto)] : []),
          ...(x.blocos ?? []),
        ]),
      ],
      link: partes.find((x) => x.link && !x.itens?.length)?.link,
    },
  };
}
