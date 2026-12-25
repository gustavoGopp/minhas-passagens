/**
 * Dos pedidos que a IA separou ao plano: um cartão, um botão (exemplos 1 a 9 e 16 a 20 da
 * tabela aprovada pelo dono em 25/12/2026, em plano.test.ts). Um pedido só, claro, segue por
 * decidir.ts, como antes. A IA aponta; as datas, os preços e o que está comprado são do app, e
 * cada pedido é conferido com as palavras da pessoa que o pedem. Lógica pura.
 */
import { addDays } from "@/lib/holidays/dates";
import { nota, type Bloco } from "./blocos";
import type { FlightRow } from "@/lib/trips/draft";
import { doCodigo, partidaLocal, type Contexto } from "./contexto";
import {
  combinaComODia,
  disseAlgo,
  horaClara,
  oQueDisse,
  simples,
  type Dito,
} from "./datas-da-frase";
import { antesQueVale, decidir, lerSemana, type Decisao } from "./decidir";
import { falaDeTodos, juntar, parteDe, type Parte, type Pedido } from "./partes";
import { MAX_ITENS, type ItemDoPlano } from "./plano-tipos";
import { abrir, semanasDoPedido, type PedidoDaIA } from "./schema";
import { diasDe } from "./vigiar";

const MENOS =
  /\b(?:menos|exceto|(?<!\b(?:jog\w+|est\w+|to|tou|fi[cq]\w+|vou) )fora(?= (?:[ao]s?|em|n[ao]s?)\b)|tirando|so nao|com excecao d[aeo])\b/;
/** Só onde "menos" tira uma data: em "250 a menos" ele fala de dinheiro. */
const COM_EXCECAO = ["nao_viajo", "ligar_monitor", "nao_vou_usar"];

/** As palavras que pedem isto; se a IA não as copiou da frase, vale a frase inteira. */
function prepararPedido(
  p: PedidoDaIA,
  frase: string,
  sozinho: boolean,
  antes: { frase: string; acao: string } | undefined,
  c: Contexto,
): Omit<Pedido, "canceladas"> {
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
    tirado: diasDe(menos, oQueDisse(menos, "", c.hoje), c),
    tiradoSo: oQueDisse(menos, "", c.hoje).sentido,
  };
}

const chave = (i: ItemDoPlano) => JSON.stringify(i.faz);

const seguintes = (de: string, n: number) => Array.from({ length: n }, (_, i) => addDays(de, i));

/** Datas ditas que nada no cartão atende: a IA pode ter esquecido uma parte. */
function datasSoltas(frase: string, dias: string[], respondidas: Dito["datas"], c: Contexto) {
  const casa = (x: Dito["datas"][number], dia: string) =>
    combinaComODia({ ...oQueDisse("", "", c.hoje), datas: [x] }, [dia], [], "algum");
  const daSemana = (dia: string) => {
    const s = c.semanas?.find((y) => y.inicio <= dia && dia <= y.fim);
    return s ? seguintes(s.inicio, 7) : [dia];
  };
  const atendidos = dias.flatMap(daSemana);
  const soltas = oQueDisse(frase, "", c.hoje).datas.filter(
    (x) =>
      !atendidos.some((dia) => casa(x, dia)) &&
      !respondidas.some((y) => y.dia === x.dia && y.mes === x.mes),
  );
  if (!soltas.length) return [];
  const dois = (n: number) => String(n).padStart(2, "0");
  const nomes = soltas.map((x) => (x.mes ? `${dois(x.dia)}/${dois(x.mes)}` : `dia ${x.dia}`));
  return [nota(`Você falou também de ${nomes.join(" e de ")}: isso não está aqui. Peça de novo.`)];
}

function esquecidas(
  frase: string,
  pedidos: { pedido: Omit<Pedido, "canceladas">; parte: Parte }[],
  c: Contexto,
): Bloco[] {
  const dias = pedidos.flatMap(({ pedido, parte }) => [
    ...[...(parte.itens ?? []), ...(parte.duvidas ?? []).flatMap((d) => d.opcoes[0].item)].flatMap(
      (i) => i.dia ?? [],
    ),
    ...seguintes(c.hoje, 366).filter(pedido.tirado),
  ]);
  // O que virou resposta, pergunta ou "já está assim" também foi atendido.
  const respondidas = pedidos.flatMap(({ pedido, parte }) =>
    parte.texto || parte.pergunta || parte.fora?.length ? pedido.dito.datas : [],
  );
  return datasSoltas(frase, dias, respondidas, c);
}

/** O mesmo num cartão de um pedido só. */
function comEsquecidas(d: Decisao, frase: string, c: Contexto): Decisao {
  const dias = diasDaDecisao(d, c);
  const notas = dias ? datasSoltas(frase, dias, [], c) : [];
  return notas.length && "blocos" in d ? { ...d, blocos: [...(d.blocos ?? []), ...notas] } : d;
}

const QUANTAS = /\b(duas|tres|quatro|cinco|seis|[2-6]) (?:(?:ultim|primeir|proxim)as? )?semanas?\b/;
/** "Três semanas" e a IA achou duas: o cartão diz. */
function semanasQueFaltam({ p, frase }: Pick<Pedido, "p" | "frase">): Bloco[] {
  const [, dita] = QUANTAS.exec(simples(frase)) ?? [];
  if (!dita || p.acao !== "nao_viajo") return [];
  const n = Number(dita) || ["duas", "tres", "quatro", "cinco", "seis"].indexOf(dita) + 2;
  const achadas = semanasDoPedido(p.semanas).length;
  return achadas < n
    ? [nota(`Você falou em ${n} semanas e eu achei ${achadas}: confira as datas.`)]
    : [];
}

/** Os dias de que um cartão de um pedido só trata; null quando não dá para saber. */
function diasDaDecisao(d: Decisao, c: Contexto): string[] | null {
  const doVoo = (serve: (f: FlightRow) => boolean) =>
    [...c.viagens, ...c.historico].filter(serve).map((f) => partidaLocal(f).slice(0, 10));
  switch (d.tipo) {
    case "confirmar-cancelamento":
      return doVoo((f) => f.booking_id === d.bookingId);
    case "checkin":
    case "confirmar-checkin":
      return doVoo((f) => f.id === d.flightId);
    case "marcar":
    case "confirmar-semana":
      return d.trechos.map((t) => t.dia);
    case "confirmar-compra":
      return [
        d.rascunho.purchased_on,
        ...d.rascunho.legs.map((l) => l.departure_local.slice(0, 10)),
      ];
    case "confirmar-alvo":
      return [];
    default:
      return null;
  }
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

/**
 * "Cancelei o voo do dia 11 e comprei LATAM às 9h10": sem outro dia dito, a compra é no lugar
 * da cancelada (frase 47 da prova). Só com uma cancelada e uma hora clara; o cartão avisa.
 */
function noLugarDaCancelada(p: PedidoDaIA, pedidos: PedidoDaIA[], c: Contexto): PedidoDaIA {
  if (p.acao !== "comprei" || p.comprados.length) return p;
  const canceladas = pedidos.filter((x) => ["cancelei", "cancelaram_voo"].includes(x.acao));
  const codigos = [...new Set(canceladas.flatMap((x) => x.viagens))];
  const f = codigos.length === 1 ? doCodigo("v", codigos[0], c.viagens) : undefined;
  const dito = oQueDisse(p.palavras, "", c.hoje);
  const hora = horaClara(p.palavras);
  if (!f || !hora || disseAlgo({ ...dito, horas: [] })) return p;
  const partida = `${partidaLocal(f).slice(0, 10)}T${hora}`;
  const { origin: origem, destination: destino } = f;
  return { ...p, comprados: [{ origem, destino, partida, chegada: "", numero: "" }] };
}

/** O que o app faz com tudo o que a IA separou da frase. */
export function decidirPedidos(
  frase: string,
  daIA: PedidoDaIA[],
  c: Contexto,
  antes?: { frase: string; acao: string },
): { decisao: Decisao; acao: string } {
  // "E agora?" ao lado de um pedido de verdade: sem dizer o que é proibido, não é recusa.
  const reais = daIA.filter((p) => p.acao !== "nao_faco" || p.proibido !== "nenhum");
  const ditos = reais.length ? reais : daIA;
  const pedidos = ditos.map((p) => noLugarDaCancelada(p, ditos, c));
  const completou = pedidos.some((p, i) => p !== ditos[i]);
  const acao = pedidos[0]?.acao ?? "perguntar";
  const sozinho = pedidos.length === 1;
  const simplesmente = sozinho ? umSo(pedidos[0], frase, antes, c) : null;
  if (simplesmente) return { decisao: comEsquecidas(simplesmente, frase, c), acao };

  const preparados = pedidos.map((p) => prepararPedido(p, frase, sozinho, antes, c));
  // O alvo novo e o cancelamento mudam o que os outros pedidos encontram.
  const antesDosOutros = preparados
    .filter((x) => ["cancelei", "preco_alvo"].includes(x.p.acao))
    .flatMap((x) => parteDe({ ...x, canceladas: new Set() }, c).itens ?? []);
  const alvos = new Map(
    antesDosOutros.flatMap(({ faz }) => (faz.tipo === "alvo" ? [[faz.id, faz.cents]] : [])),
  );
  const canceladas = new Set(
    antesDosOutros.flatMap(({ faz }) => (faz.tipo === "cancelamento" ? [faz.bookingId] : [])),
  );
  const comAlvos = {
    ...c,
    monitores: c.monitores.map((m) => ({ ...m, target_cents: alvos.get(m.id) ?? m.target_cents })),
  };
  const partes = preparados.map((x) =>
    parteDe({ ...x, canceladas }, x.p.acao === "ligar_monitor" ? comAlvos : c),
  );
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
        ...(completou ? [nota("Usei o dia e o trecho da passagem cancelada: confira.")] : []),
        ...perguntas.map((q) => nota(`Faltou saber: ${q}`)),
        ...preparados.flatMap(semanasQueFaltam),
        ...esquecidas(
          frase,
          preparados.map((pedido, i) => ({ pedido, parte: partes[i] })),
          c,
        ),
        ...partes.flatMap((x) => [...(x.texto ? [nota(x.texto)] : []), ...(x.blocos ?? [])]),
      ],
      link: partes.find((x) => x.link && !x.itens?.length)?.link,
    },
  };
}
