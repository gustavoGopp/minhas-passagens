/**
 * O que cada pedido põe no plano (exemplos 1 a 4, 8, 9 e 16 a 20 da tabela aprovada pelo dono
 * em 25/12/2026, em plano.test.ts). Lógica pura.
 */
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import { nearThreshold } from "@/lib/prices/alerts";
import { describeRule } from "@/lib/prices/rule";
import { conselhosDoNaoUso } from "@/lib/protecao/nao-uso";
import type { Semana } from "@/lib/semanas/semanas";
import { ddmm } from "@/lib/semanas/textos";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { draftSchema, rowsFromDraft, type FlightRow } from "@/lib/trips/draft";
import { valorDa } from "@/lib/trips/reports";
import { emUso, type SemUso } from "@/lib/trips/sem-uso";
import { nota, type Bloco } from "./blocos";
import {
  doCodigo,
  partidaLocal,
  sentidoDe,
  type Contexto,
  type MonitorDaConversa,
} from "./contexto";
import {
  combinaComODia,
  combinaComODiaDaSemana,
  companhiasDitas,
  disseAlgo,
  simples,
  type Dito,
} from "./datas-da-frase";
import {
  decidir,
  lerSemana,
  maiuscula,
  TELAS,
  type Decisao,
  type Link,
  type Qual,
} from "./decidir";
import { mostrar } from "./mostrar";
import type { Duvida, ItemDoPlano } from "./plano-tipos";
import { combina } from "./qual-viagem";
import { abrir, semanasDoPedido, type PedidoDaIA } from "./schema";
import { datasParaVigiar, type Fora } from "./vigiar";

/** O que um pedido põe no cartão. */
export interface Parte {
  itens?: ItemDoPlano[];
  duvidas?: Duvida[];
  fora?: Fora[];
  /** O app precisa saber mais; sozinho, vira pergunta. */
  pergunta?: string;
  /** Uma resposta que não grava nada; sozinha, é a resposta inteira. */
  texto?: string;
  blocos?: Bloco[];
  link?: Link;
}
/** Um pedido com as palavras que o pedem, sem o que ela tirou dele. */
export interface Pedido {
  p: PedidoDaIA;
  frase: string;
  antes: string;
  dito: Dito;
  tirado: (dia: string) => boolean;
  /** "Menos a volta do dia 21" tira só a volta; sem dizer qual, a semana inteira. */
  tiradoSo: Qual | null;
  /** Passagens que este mesmo plano marca como canceladas. */
  canceladas: Set<string>;
}

const futura = (f: FlightRow, c: Contexto) => Date.parse(f.departs_at) > Date.parse(c.now);
type Trecho = Pick<FlightRow, "origin" | "destination" | "departs_at" | "airline">;
const diaDa = (f: Trecho) => partidaLocal(f).slice(0, 10);
const horaDa = (f: Trecho) => partidaLocal(f).slice(11, 16);
/** "a volta de qui 28/01"; fora da rotina, "o voo de qui 28/01". */
function nomeDa(f: Trecho, c: Contexto): string {
  const artigo = sentidoDe(f, c) ? `a ${sentidoDe(f, c)}` : isBus(f.airline) ? "o ônibus" : "o voo";
  return `${artigo} de ${diaEHora(diaDa(f))}`;
}
/** "R$ 238"; vazio sem valor em reais. */
function pagoPor(f: FlightRow, c: Contexto): string {
  const b = c.passagens.get(f.booking_id);
  const cents = b && b.currency === "BRL" ? valorDa(b) : null;
  return cents == null ? "" : reaisCurtos(cents);
}
/** "10 a 16/01"; quando o mês muda no meio, "27/12 a 02/01". */
const periodo = (s: Semana) =>
  `${s.inicio.slice(5, 7) === s.fim.slice(5, 7) ? s.inicio.slice(8, 10) : ddmm(s.inicio)} a ${ddmm(s.fim)}`;

function itemDeUso(f: FlightRow, valor: SemUso | null, c: Contexto): ItemDoPlano {
  const pago = pagoPor(f, c);
  const compra = `${airlineName(f.airline)}, ${horaDa(f)}`;
  return {
    titulo: `${valor ? "Não vou" : "Vou"} usar ${nomeDa(f, c)}`,
    detalhe: valor
      ? [
          `${compra}, já paga${pago ? ` (${pago})` : ""}`,
          ...(valor === "outro_jeito" ? ["Volta a contar como “falta comprar”"] : []),
        ].join(". ")
      : compra,
    faz: { tipo: "uso", flightId: f.id, valor },
    dia: diaDa(f),
  };
}
const conselhos = (fs: FlightRow[], c: Contexto) =>
  [
    ...new Set(
      fs.flatMap((f) =>
        conselhosDoNaoUso({
          f,
          // O que sai junto no mesmo plano também não vai ser usado.
          daPassagem: c.viagens.filter((x) => x.booking_id === f.booking_id && !fs.includes(x)),
          now: c.now,
        }),
      ),
    ),
  ].map(nota);

/** Uma ou mais semanas; o trecho já comprado entra como "não vou usar" (exemplo 2). */
function naoViajo(
  { p, frase, antes, dito, tirado, tiradoSo, canceladas }: Pedido,
  c: Contexto,
): Parte {
  const partes = abrir(p).map((e): Parte & { semUso: FlightRow[] } => {
    const lida = lerSemana(dito, e, c);
    if ("duvida" in lida) return { ...emParte(lida.duvida), semUso: [] };
    const { s } = lida;
    const tirada = (q: Qual) => {
      const x = s[q];
      const dias = x?.tipo === "falta" ? x.datas : x?.tipo === "comprada" ? [diaDa(x.voo)] : [];
      return dias.some(tirado);
    };
    if (!tiradoSo && lida.quais.some(tirada)) return { semUso: [] };
    const quais = lida.quais.filter((q) => q !== tiradoSo || !tirada(q));
    if (!quais.length) return { semUso: [] };
    const voos = (q: Qual) => {
      const x = s[q];
      return x?.tipo === "comprada"
        ? [x.voo, ...s.outras.filter((f) => sentidoDe(f, c) === q)].filter(
            (f) => futura(f, c) && !canceladas.has(f.booking_id),
          )
        : [];
    };
    const semUso = quais.flatMap(voos);
    // O trecho cancelado neste mesmo plano volta a faltar.
    const faltam = quais.filter((q) => {
      const x = s[q];
      return (
        x?.tipo === "falta" ||
        (x?.tipo === "comprada" && canceladas.has(x.voo.booking_id) && !voos(q).length)
      );
    });
    if (!faltam.length && !semUso.length)
      return { ...emParte(decidir(frase, e, c, antes)), semUso };
    const outra: Qual = faltam[0] === "ida" ? "volta" : "ida";
    const comprada = quais.includes(outra) && s[outra]?.tipo === "comprada";
    return {
      semUso,
      itens: faltam.length
        ? [
            {
              titulo: `Não viajo, ${periodo(s)}`,
              detalhe:
                faltam.length > 1
                  ? "Ida e volta"
                  : `Só a ${faltam[0]}${comprada ? `: a ${outra} já está comprada` : ""}`,
              faz: { tipo: "nao_viajo", semana: s.inicio, quais: faltam },
              dia: s.inicio,
            },
          ]
        : [],
    };
  });
  const semUso = [...new Set(partes.flatMap((x) => x.semUso))];
  const junta = juntar(partes);
  return {
    ...junta,
    itens: [...(junta.itens ?? []), ...semUso.map((f) => itemDeUso(f, "nao_viajo", c))],
    blocos: [...(junta.blocos ?? []), ...conselhos(semUso, c)],
  };
}

function voltoAViajar({ p, frase, antes, dito }: Pedido, c: Contexto): Parte {
  return juntar(
    abrir(p).map((e): Parte => {
      const lida = lerSemana(dito, e, c);
      if ("duvida" in lida) return emParte(lida.duvida);
      const { s } = lida;
      const quais = lida.quais.filter((q) => s[q]?.tipo === "sem-viagem");
      if (!quais.length) return emParte(decidir(frase, e, c, antes));
      return {
        itens: [
          {
            titulo: `Volto a viajar, ${periodo(s)}`,
            detalhe: `Volto a cobrar ${quais.map((q) => `a ${q}`).join(" e ")}`,
            faz: { tipo: "volto", semana: s.inicio, quais },
            dia: s.inicio,
          },
        ],
      };
    }),
  );
}

const TODAS = /\b(ambas|ambos|todas|todos|nenhuma|nenhum|as duas|os dois|as tres)\b/;
/**
 * Que passagens ela quis dizer? As da IA, conferidas com a frase. Duas no mesmo dia que a
 * frase não separa viram dúvida, mesmo que a IA tenha escolhido uma (exemplo 8).
 */
function escolher(pedido: Pedido, candidatas: FlightRow[], c: Contexto) {
  const { p, frase, antes, dito } = pedido;
  const tudo = `${antes} ${frase}`;
  const ditas = candidatas.filter((f) =>
    p.viagens.some((v) => doCodigo("v", v, c.viagens)?.id === f.id),
  );
  const dicas = disseAlgo(dito) || companhiasDitas(tudo).length > 0;
  // "Não vou usar essa": sem nada na frase, só vale uma apontada, e ela confere no cartão.
  if (!dicas) return { certas: ditas.length === 1 ? ditas : [], duvidas: [] };
  const combinam = candidatas.filter((f) => combina(tudo, dito, f, c) && !pedido.tirado(diaDa(f)));
  const porDia = new Map<string, FlightRow[]>();
  for (const f of combinam) porDia.set(diaDa(f), [...(porDia.get(diaDa(f)) ?? []), f]);
  const certas: FlightRow[] = [];
  const duvidas: FlightRow[][] = [];
  for (const doDia of porDia.values()) {
    if (ditas.length && !doDia.some((f) => ditas.includes(f))) continue;
    // Dois passageiros no mesmo voo são um trecho só.
    const voos = doDia.filter(
      (f, i) =>
        doDia.findIndex((x) => x.booking_id === f.booking_id && x.departs_at === f.departs_at) ===
        i,
    );
    if (voos.length === 1 || TODAS.test(simples(frase))) certas.push(...voos);
    else duvidas.push(voos);
  }
  // Sem a IA dizer quais, muitos dias diferentes não são uma resposta.
  if (!ditas.length && porDia.size > 1) return { certas: [], duvidas: [] };
  return { certas, duvidas };
}

/** "Qual volta de 28/01 você não vai usar?", com a hora, a companhia e o que custou. */
function duvida(
  voos: FlightRow[],
  verbo: string,
  item: (f: FlightRow) => ItemDoPlano,
  c: Contexto,
): Duvida {
  const sentidos = new Set(voos.map((f) => sentidoDe(f, c)));
  const nome = (sentidos.size === 1 && [...sentidos][0]) || "passagem";
  return {
    pergunta: `Qual ${nome} de ${ddmm(diaDa(voos[0]))} você ${verbo}?`,
    opcoes: voos.slice(0, 6).map((f) => ({
      rotulo: [horaDa(f), airlineName(f.airline), pagoPor(f, c)].filter(Boolean).join(", "),
      item: item(f),
    })),
  };
}

const DE_OUTRO_JEITO =
  /\b(vou|volto|voltar|viajo|ir|indo)( \w+)? (de|com|pel[ao]|n[ao]|noutr[ao])\b|\boutr[ao] (jeito|meio|voo|passagem|horario|dia|companhia)\b|\bcomprei\b/;
function naoVouUsar(pedido: Pedido, c: Contexto): Parte {
  const { p, frase } = pedido;
  const candidatas = c.viagens.filter((f) => futura(f, c));
  const { certas, duvidas } = escolher(pedido, candidatas, c);
  if (!certas.length && !duvidas.length)
    return { pergunta: "Qual passagem você não vai usar? Diga o dia, como “a do dia 14/01”." };
  const semAPassagem = simples(frase).replace(/\bnao vou usar\b/g, " ");
  const valor: SemUso =
    p.de_outro_jeito && DE_OUTRO_JEITO.test(semAPassagem) ? "outro_jeito" : "nao_viajo";
  const jaMarcadas = certas.filter((f) => f.sem_uso === valor);
  const novas = certas.filter((f) => f.sem_uso !== valor);
  return {
    itens: novas.map((f) => itemDeUso(f, valor, c)),
    duvidas: duvidas.map((v) => duvida(v, "não vai usar", (f) => itemDeUso(f, valor, c), c)),
    fora: jaMarcadas.map((f) => ({
      titulo: maiuscula(nomeDa(f, c)),
      detalhe: "já estava como “não vou usar”",
    })),
    blocos: conselhos(novas, c),
  };
}

function vouUsar(pedido: Pedido, c: Contexto): Parte {
  const paradas = c.viagens.filter((f) => !emUso(f) && futura(f, c));
  if (!paradas.length)
    return { texto: "Nenhuma passagem sua está como “não vou usar”.", link: TELAS.passagens };
  const { certas, duvidas } = escolher(pedido, paradas, c);
  if (!certas.length && !duvidas.length)
    return { pergunta: "Qual passagem você vai usar? Diga o dia, como “a do dia 14/01”." };
  const outra = (f: FlightRow) =>
    c.semanas?.some((s) =>
      [s.ida, s.volta].some(
        (x) =>
          x?.tipo === "comprada" &&
          x.voo.id !== f.id &&
          sentidoDe(x.voo, c) === sentidoDe(f, c) &&
          s.inicio <= diaDa(f) &&
          diaDa(f) <= s.fim,
      ),
    );
  return {
    itens: certas.map((f) => itemDeUso(f, null, c)),
    duvidas: duvidas.map((v) => duvida(v, "vai usar", (f) => itemDeUso(f, null, c), c)),
    blocos: certas
      .filter(outra)
      .map((f) => nota(`Você já comprou outra no lugar d${nomeDa(f, c)}: ficam duas.`)),
  };
}

function cancelei(pedido: Pedido, c: Contexto): Parte {
  const [e] = abrir(pedido.p);
  const d = decidir(pedido.frase, e, c, pedido.antes);
  const item = (f: FlightRow): ItemDoPlano => {
    const trechos = c.viagens.filter((x) => x.booking_id === f.booking_id);
    return {
      titulo: `Marcar como cancelada ${trechos.length > 1 ? "a passagem inteira, com " : ""}${trechos.map((x) => nomeDa(x, c)).join(" e ")}`,
      detalhe: `${airlineName(f.airline)}, ${horaDa(f)}. Só aqui no app; na companhia é com você`,
      faz: { tipo: "cancelamento", bookingId: f.booking_id },
      dia: diaDa(f),
    };
  };
  if (d.tipo === "confirmar-cancelamento")
    return {
      itens: c.viagens
        .filter((f) => f.booking_id === d.bookingId)
        .slice(0, 1)
        .map(item),
    };
  if (d.tipo !== "pergunta") return emParte(d);
  const inteiras = c.viagens.filter((f) => futura(f, c) && !c.comTrechoUsado.has(f.booking_id));
  const { duvidas } = escolher(pedido, inteiras, c);
  return duvidas.length
    ? { duvidas: duvidas.map((v) => duvida(v, "cancelou", item, c)) }
    : emParte(d);
}

/** "Baixar o alvo da volta"; com mais de um monitor no sentido, diz qual. */
function itemDeAlvo(m: MonitorDaConversa, cents: number, c: Contexto): ItemDoPlano {
  const qual = sentidoDe(m, c);
  const unico = c.monitores.filter((x) => sentidoDe(x, c) === qual).length === 1;
  const nome = qual ? `da ${qual}` : `de ${m.origin} → ${m.destination}`;
  return {
    titulo: `${cents < m.target_cents ? "Baixar" : "Subir"} o alvo ${nome}`,
    detalhe: [
      ...(unico ? [] : [m.name || describeRule(m.rule)]),
      `De ${reaisCurtos(m.target_cents)}`,
      `Avisa até ${reaisCurtos(nearThreshold({ ...m, target_cents: cents }))}`,
    ].join(". "),
    valor: reaisCurtos(cents),
    faz: { tipo: "alvo", id: m.id, cents },
  };
}

/** "Todas as voltas" são só as voltas. */
function monitoresDe(frase: string, c: Contexto): string[] {
  const t = simples(frase);
  const [idas, voltas] = [/\bidas?\b/.test(t), /\bvoltas?\b/.test(t)];
  const so = idas === voltas ? null : idas ? "ida" : "volta";
  return c.monitores.flatMap((m, i) => (!so || sentidoDe(m, c) === so ? [`m${i + 1}`] : []));
}
/** "Em todos": quem lista os monitores é o app. */
export const falaDeTodos = (frase: string) => /\b(todos|todas|tudo|geral)\b/.test(simples(frase));

function precoAlvo({ p, frase, antes }: Pedido, c: Contexto): Parte {
  const [e] = abrir(p);
  const monitores = falaDeTodos(frase) ? monitoresDe(frase, c) : e.monitores;
  const d = decidir(frase, { ...e, monitores }, c, antes);
  if (d.tipo !== "confirmar-alvo") return emParte(d);
  const mudam = c.monitores.filter((m) => d.ids.includes(m.id) && m.target_cents !== d.cents);
  if (!mudam.length)
    return { texto: `O alvo já é ${reaisCurtos(d.cents)}: nada a mudar.`, link: TELAS.precos };
  return { itens: mudam.map((m) => itemDeAlvo(m, d.cents, c)) };
}

function ligarMonitor({ p, frase, dito, tirado }: Pedido, c: Contexto): Parte {
  if (!c.rotina)
    return {
      texto:
        "Para isso eu copio o alvo e os horários dos monitores de toda semana, e você não tem.",
      link: { href: "/app/nova?jeito=quero", nome: "Quero comprar" },
    };
  const { itens, fora } = datasParaVigiar(
    { frase, dito, viagens: p.viagens, semanas: p.semanas },
    tirado,
    c,
  );
  if (itens.length || fora.length)
    return {
      itens,
      fora,
      texto: itens.length ? undefined : "Nada novo para vigiar:",
      link: itens.length ? undefined : TELAS.precos,
    };
  return disseAlgo(dito) || p.viagens.length || p.semanas.length
    ? { texto: "Não achei trecho seu nessas datas para vigiar.", link: TELAS.semanas }
    : { pergunta: "Vigiar o preço de quais datas? Diga o mês ou os dias." };
}

const COM_VOCE: Record<Exclude<PedidoDaIA["proibido"], "nenhum">, string> = {
  comprar: "Comprar é com você.",
  pagar: "Pagar é com você.",
  apagar: "Apagar eu não faço por aqui: é na tela da passagem.",
  cancelar: "Cancelar na companhia é com você. Depois, me diga “cancelei”.",
  outro: "Uma parte do que você pediu eu não faço por aqui.",
};
/** O que fica com ela, com o caminho ao lado (exemplo 9). */
function naoFaco({ p, dito, frase }: Pedido, c: Contexto): Parte {
  const qual = p.proibido === "nenhum" ? "outro" : p.proibido;
  // O trecho só aparece se é do dia que ela disse.
  const doDia = (datas: string[]) =>
    combinaComODia(dito, datas, [], "algum") && combinaComODiaDaSemana(dito, datas);
  const semanas = semanasDoPedido(p.semanas).flatMap(({ semana, trechos }) => {
    const s = doCodigo("s", semana, c.semanas ?? []);
    if (!s) return [];
    return (["ida", "volta"] as const).flatMap((q) => {
      const x = s[q];
      const pedida = trechos === q || (trechos !== "ida" && trechos !== "volta");
      return pedida && x?.tipo === "falta" && doDia(x.datas) ? [`${semana}.${q}`] : [];
    });
  });
  const viagens = p.viagens.filter((v) => {
    const f = doCodigo("v", v, c.viagens);
    return f && doDia([diaDa(f)]);
  });
  const { blocos } = mostrar(qual === "comprar" ? semanas : viagens, c, [], frase);
  const caminho = qual === "comprar" && blocos.length ? " O caminho está aqui:" : "";
  return {
    texto: `${COM_VOCE[qual]}${caminho}`,
    blocos,
    link:
      blocos.length || qual === "outro"
        ? undefined
        : qual === "comprar" || qual === "pagar"
          ? TELAS.semanas
          : TELAS.passagens,
  };
}

/** Check-in, compra e o que a companhia fez: as mesmas regras de sempre, como item. */
function deSempre({ p, frase, antes }: Pedido, c: Contexto): Parte {
  const [e] = abrir(p);
  const d = decidir(frase, e, c, antes);
  if (d.tipo === "checkin" || d.tipo === "confirmar-checkin") {
    const f = c.viagens.find((x) => x.id === d.flightId)!;
    return {
      itens: [
        {
          titulo: `Check-in feito, ${nomeDa(f, c).replace(/^[ao] /, "")}`,
          detalhe: `${airlineName(f.airline)}, ${horaDa(f)}`,
          faz: { tipo: "checkin", flightId: f.id },
          dia: diaDa(f),
        },
      ],
    };
  }
  if (d.tipo !== "confirmar-compra") return emParte(d);
  const rascunho = draftSchema.parse(d.rascunho);
  const { booking, flights } = rowsFromDraft(rascunho);
  const trechos = flights.map((f) => nomeDa(f, c));
  const pago = booking.amount_cents;
  return {
    itens: [
      {
        titulo: `Salvar ${trechos.join(" e ")}`,
        detalhe: [
          airlineName(booking.airline),
          horaDa(flights[0]),
          booking.miles ? `${booking.miles.toLocaleString("pt-BR")} milhas` : "",
          !pago && !booking.miles ? "sem valor: fica fora dos gastos" : "",
        ]
          .filter(Boolean)
          .join(", "),
        valor: pago ? reaisCurtos(pago) : undefined,
        faz: { tipo: "compra", rascunho },
        dia: diaDa(flights[0]),
      },
    ],
  };
}

/** O que decidir.ts disse, quando não é algo a gravar. */
function emParte(d: Decisao): Parte {
  if (d.tipo === "pergunta") return { pergunta: d.texto };
  return d.tipo === "resposta" ? { texto: d.texto, blocos: d.blocos, link: d.link } : {};
}

export function juntar(partes: Parte[]): Parte {
  return {
    itens: partes.flatMap((x) => x.itens ?? []),
    duvidas: partes.flatMap((x) => x.duvidas ?? []),
    fora: partes.flatMap((x) => x.fora ?? []),
    pergunta: partes.find((x) => x.pergunta)?.pergunta,
    texto: [...new Set(partes.flatMap((x) => x.texto ?? []))].join(" ") || undefined,
    blocos: partes.flatMap((x) => x.blocos ?? []),
    link: partes.find((x) => x.link)?.link,
  };
}

export function parteDe(pedido: Pedido, c: Contexto): Parte {
  switch (pedido.p.acao) {
    case "nao_viajo":
      return naoViajo(pedido, c);
    case "vou_viajar":
      return voltoAViajar(pedido, c);
    case "nao_vou_usar":
      return naoVouUsar(pedido, c);
    case "vou_usar":
      return vouUsar(pedido, c);
    case "cancelei":
      return cancelei(pedido, c);
    case "preco_alvo":
      return precoAlvo(pedido, c);
    case "ligar_monitor":
      return ligarMonitor(pedido, c);
    case "nao_faco":
      return naoFaco(pedido, c);
    default:
      return deSempre(pedido, c);
  }
}
