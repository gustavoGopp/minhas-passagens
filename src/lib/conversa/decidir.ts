/**
 * Do que a IA entendeu ao que o app faz (exemplos aprovados pelo dono em 24/12, em
 * decidir.test.ts). Aqui a escolha da IA é conferida com os dados do app e com as datas
 * que a pessoa escreveu; o que não bate vira pergunta, nunca gravação. "Não viajo" e
 * check-in valem na hora; compra, cancelamento e preço-alvo esperam a confirmação.
 * Lógica pura.
 */
import { addDays, weekday } from "@/lib/holidays/dates";
import { nearThreshold } from "@/lib/prices/alerts";
import { reaisCurtos } from "@/lib/prices/lista";
import { cidadeDe, mesmasCidades } from "@/lib/prices/resolvidas";
import { describeRule } from "@/lib/prices/rule";
import type { TrechoDaSemana } from "@/lib/semanas/sem-viagem";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { datasOu, ddmm } from "@/lib/semanas/textos";
import { airportTimeZone } from "@/lib/airports";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { checkinState } from "@/lib/trips/checkin";
import {
  DEFAULT_TZ,
  draftSchema,
  rowsFromDraft,
  type BookingDraft,
  type FlightRow,
} from "@/lib/trips/draft";
import { apoioDoMes, nomeDoMes, resumoDoAno, semValorDoAno } from "@/lib/trips/gastos";
import { formatBRL, formatMoney } from "@/lib/trips/summary";
import { otherCurrencyTotals } from "@/lib/trips/reports";
import { formatInZone, localDateTimeProblem } from "@/lib/trips/time";
import { numeroDoVoo } from "@/lib/trips/visual";
import { doCodigo, partidaLocal, type Contexto } from "./contexto";
import {
  combinaComAHora,
  combinaComODia,
  combinaComODiaDaSemana,
  diasDesdeACompra,
  companhiasDitas,
  falaDeCompanhia,
  falaDeIntervalo,
  falaDeOutraMoeda,
  falaEmChegar,
  falaEmVoltar,
  oQueDisse,
  pedidoClaro,
  pedeOProximo,
  pedeUmPedaco,
  temNegacao,
  disseAlgo,
  type Dito,
} from "./datas-da-frase";
import type { Entendido } from "./schema";

export interface Link {
  href: string;
  nome: string;
}
export type Decisao =
  | { tipo: "pergunta"; texto: string }
  | { tipo: "resposta"; texto: string; linhas?: string[]; link?: Link }
  | { tipo: "marcar"; texto: string; trechos: TrechoDaSemana[]; soltar: string[] }
  | {
      tipo: "confirmar-semana";
      texto: string;
      linhas: string[];
      trechos: TrechoDaSemana[];
      soltar: string[];
    }
  | { tipo: "desmarcar"; texto: string; ids: string[] }
  | { tipo: "confirmar-desmarcar"; texto: string; linhas: string[]; ids: string[] }
  | { tipo: "checkin"; texto: string; flightId: string }
  | { tipo: "confirmar-checkin"; texto: string; linhas: string[]; flightId: string }
  | { tipo: "confirmar-compra"; texto: string; linhas: string[]; rascunho: BookingDraft }
  | { tipo: "confirmar-cancelamento"; texto: string; linhas: string[]; bookingId: string }
  | { tipo: "confirmar-alvo"; texto: string; linhas: string[]; ids: string[]; cents: number };

const pergunta = (texto: string): Decisao => ({ tipo: "pergunta", texto });
const resposta = (texto: string, extra: { linhas?: string[]; link?: Link } = {}): Decisao => ({
  tipo: "resposta",
  texto,
  ...extra,
});

const TELAS: Record<Exclude<Entendido["tela"], "nenhuma">, Link> = {
  semanas: { href: "/app/semanas", nome: "Próximas semanas" },
  precos: { href: "/app/monitor", nome: "Preços" },
  calendario: { href: "/app/calendario", nome: "Calendário" },
  gastos: { href: "/app/gastos", nome: "Gastos" },
  creditos: { href: "/app/creditos", nome: "Créditos" },
  passagens: { href: "/app/passagens", nome: "Passagens" },
};
const NAO_ENTENDI = "Não entendi. Pode dizer de outro jeito?";
/** Teto de um valor em reais: acima disso, quase sempre é erro de leitura. */
const MAX_REAIS = 100_000;

const valorOk = (v: number) => Number.isFinite(v) && v > 0 && v <= MAX_REAIS;
const maiuscula = (t: string) => t[0].toUpperCase() + t.slice(1);
const dinheiro = (v: number) => v.toFixed(2).replace(".", ",");
const rota = (f: { origin: string; destination: string }) => `${f.origin} → ${f.destination}`;
const quando = (f: Pick<FlightRow, "origin" | "departs_at">, now: string) =>
  formatInZone(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ, now);
const nomeDoTrecho = (f: FlightRow) =>
  isBus(f.airline)
    ? "Ônibus"
    : [airlineName(f.airline), numeroDoVoo(f.flight_number, f.airline)].filter(Boolean).join(" ");
const linhaDaViagem = (f: FlightRow, now: string) =>
  [quando(f, now), rota(f), nomeDoTrecho(f)].join(", ");

/**
 * O que foi dito antes ainda vale? Só quando a frase nova segue o mesmo pedido: a data de
 * um cancelamento não serve de prova para um "não viajo". Depois de uma dúvida da própria
 * IA não se sabe qual era o pedido; aí só vale para o que espera o toque.
 */
export function antesQueVale(
  antes: { frase: string; acao: string } | undefined,
  acao: Entendido["acao"],
): string {
  if (!antes) return "";
  const naHora = ["nao_viajo", "vou_viajar", "checkin_feito"].includes(acao);
  const semPedido = ["perguntar", "nao_entendi"].includes(antes.acao);
  return antes.acao === acao || (semPedido && !naHora) ? antes.frase : "";
}

export function decidir(
  frase: string,
  e: Entendido,
  c: Contexto,
  /** O que a pessoa já tinha dito, quando a frase responde a uma pergunta do app. */
  antes = "",
): Decisao {
  // A resposta curta ("a do dia 21") manda; o que ela não diz vem da frase anterior.
  const dito = oQueDisse(frase, antes, c.hoje);
  const tudo = `${antes} ${frase}`;
  switch (e.acao) {
    case "nao_viajo":
    case "vou_viajar":
      return semana(tudo, dito, e, c);
    case "ver_viagens":
      return viagens(frase, dito, e, c);
    case "ver_gastos":
      return gastos(tudo, dito, oQueDisse(frase, "", c.hoje), e, c);
    case "checkin_feito":
      return checkin(frase, tudo, dito, e, c);
    case "comprei":
      return compra(tudo, dito, e, c);
    case "cancelei":
      return cancelamento(tudo, dito, e, c);
    case "preco_alvo":
      return alvo(frase, e, c);
    case "fora_do_alcance":
      return resposta(
        "Isso eu não faço por aqui. Não compro, não apago e não cancelo na companhia.",
        e.tela === "nenhuma" ? {} : { link: TELAS[e.tela] },
      );
    case "perguntar": {
      // Só passa o que é pergunta: a IA não pode afirmar que fez algo.
      const texto = e.pergunta.trim();
      return pergunta(/^[^.!]{3,200}\?$/.test(texto) ? texto : NAO_ENTENDI);
    }
    case "nao_entendi":
      return pergunta(NAO_ENTENDI);
  }
}

const diasDaSemana = (s: Semana) => Array.from({ length: 7 }, (_, i) => addDays(s.inicio, i));

/**
 * A semana é a que a pessoa disse? "em-parte": só uma das datas ditas cai nela ("de 11 a
 * 17", "dias 14 e 21"). "sem-data": ela não disse uma data que o app reconheça.
 */
function conferirSemana(
  d: Dito,
  s: Semana,
  c: Contexto,
): "bate" | "em-parte" | "nao-bate" | "sem-data" {
  const dias = diasDaSemana(s);
  const opcoes = (c.semanas ?? []).map((x) => diasDaSemana(x).filter((dia) => dia >= c.hoje));
  if (!combinaComODia(d, dias, opcoes, "algum")) return "nao-bate";
  if (d.semana !== null && !dias.includes(addDays(c.hoje, 7 * d.semana)))
    // No domingo, "semana que vem" pode ser a que começa amanhã.
    return d.semana === 1 && dias.includes(addDays(c.hoje, 1)) ? "em-parte" : "nao-bate";
  if (!combinaComODia(d, dias, opcoes)) return "em-parte";
  return d.datas.length || d.semana !== null ? "bate" : "sem-data";
}

function semana(tudo: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  if (!c.semanas)
    return resposta("Para isso eu preciso dos monitores de preço de toda semana, ida e volta.", {
      link: { href: "/app/monitor/novo", nome: "Novo monitor" },
    });
  const s = doCodigo("s", e.semana, c.semanas);
  if (!s) return pergunta("Em qual semana? Diga um dia dela, como “semana do dia 14/01”.");
  const conferida = conferirSemana(dito, s, c);
  if (conferida === "nao-bate")
    return pergunta("Fiquei em dúvida. Diga uma semana de cada vez, com o dia e o mês.");
  const nome = `semana de ${ddmm(s.inicio)} a ${ddmm(s.fim)}`;
  const todas: ["ida" | "volta", Perna | null][] = [
    ["ida", s.ida],
    ["volta", s.volta],
  ];
  // Ida ou volta: vale a palavra da pessoa; sem ela, a da IA.
  const daIA = e.trechos === "ida" || e.trechos === "volta" ? e.trechos : null;
  const ditoPorVerbo = falaEmVoltar(tudo) ? "volta" : null;
  const qual = dito.sentido ?? daIA;
  const pernas = todas.filter(([q]) => !qual || qual === q);
  const certeza =
    conferida === "bate" &&
    dito.datas.length <= 1 &&
    (dito.sentido ?? ditoPorVerbo) === daIA &&
    pedidoClaro(tudo, e.acao === "vou_viajar" ? "vou_viajar" : "nao_viajo");

  if (e.acao === "vou_viajar") {
    const marcadas = pernas.flatMap(([q, p]) => (p?.tipo === "sem-viagem" ? [{ q, p }] : []));
    if (!marcadas.length) return resposta(`Nada a desfazer na ${nome}: não estava marcada.`);
    const ids = [...new Set(marcadas.flatMap(({ p }) => p.marcas))];
    const quais = marcadas.map(({ q }) => q).join(" e a ");
    return certeza
      ? {
          tipo: "desmarcar",
          ids,
          texto: `Desmarquei a ${quais} da ${nome}. Volto a cobrar e a avisar preço.`,
        }
      : {
          tipo: "confirmar-desmarcar",
          ids,
          texto: `Tirar o “Não viajo” da ${nome}?`,
          linhas: [`Volto a cobrar e a avisar preço da ${quais}`],
        };
  }

  const faltam = pernas.flatMap(([q, p]) => (p?.tipo === "falta" ? [{ q, p }] : []));
  const notas = pernas.flatMap(([q, p]) => {
    if (p?.tipo === "comprada")
      return [`A ${q} já está comprada; se você cancelou, me diga “cancelei”.`];
    if (p?.tipo === "sem-viagem") return [`A ${q} já estava marcada.`];
    return [];
  });
  if (!faltam.length)
    return resposta([`Nada a marcar na ${nome}.`, ...notas].join(" "), {
      link: TELAS.semanas,
    });
  const marca = {
    trechos: faltam.map(({ p }) => p.trecho),
    soltar: [...new Set(faltam.flatMap(({ p }) => p.soltar))],
  };
  // "A semana do carnaval", "não viajo depois do dia 14": a pessoa confere antes.
  if (!certeza)
    return {
      tipo: "confirmar-semana",
      ...marca,
      texto: `Marcar que você não viaja na ${nome}?`,
      linhas: [
        ...faltam.map(({ q, p }) => `${maiuscula(q)}: ${datasOu(p.datas)}`),
        ...notas,
        ...(conferida === "em-parte" || falaDeIntervalo(tudo)
          ? ["Só esta semana; se for outra também, diga depois"]
          : []),
      ],
    };
  return {
    tipo: "marcar",
    ...marca,
    texto: [
      `Marquei que você não viaja na ${nome}: ${faltam
        .map(({ q, p }) => `${q} (${datasOu(p.datas)})`)
        .join(" e ")}. Não cobro nem aviso preço.`,
      ...notas,
    ].join(" "),
  };
}

/** Os trechos apontados pela IA, sem repetição; código que não existe é ignorado. */
const apontadas = (e: Entendido, c: Contexto) => [
  ...new Set(e.viagens.flatMap((v) => doCodigo("v", v, c.viagens) ?? [])),
];
const diaDa = (f: FlightRow) => partidaLocal(f).slice(0, 10);
const sentidoDe = (f: FlightRow, c: Contexto) =>
  c.rotina?.ida && mesmasCidades(c.rotina.ida, f)
    ? "ida"
    : c.rotina?.volta && mesmasCidades(c.rotina.volta, f)
      ? "volta"
      : null;
/** O trecho combina com o dia, a hora, o sentido e a companhia que a pessoa disse? */
function combina(frase: string, d: Dito, f: FlightRow, c: Contexto) {
  const dia = diaDa(f);
  const sentido = sentidoDe(f, c);
  const companhias = companhiasDitas(frase);
  // "O voo da semana do dia 14" é qualquer um daquela semana.
  const daSemana = /semana/i.test(frase) && d.datas.length > 0;
  const diasDe = (v: FlightRow) => (daSemana ? semanaDoDia(diaDa(v)) : [diaDa(v)]);
  return (
    combinaComODia(d, diasDe(f), c.viagens.map(diasDe), "algum") &&
    (!companhias.length || companhias.includes(f.airline)) &&
    combinaComODiaDaSemana(d, [dia]) &&
    combinaComAHora(d, partidaLocal(f)) &&
    (!d.sentido || !sentido || d.sentido === sentido) &&
    (d.semana === null || naSemana(f, addDays(c.hoje, 7 * d.semana)))
  );
}
const semanaDoDia = (dia: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(domingoDe(dia), i));
const domingoDe = (dia: string) => addDays(dia, -weekday(dia));
const naSemana = (f: FlightRow, dia: string) => domingoDe(diaDa(f)) === domingoDe(dia);

/** Quantas viagens cabem na resposta. */
const MAX_LINHAS = 12;

function viagens(frase: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  // Num intervalo ("de 10 a 15") a data dita não é a da viagem: aí vale a escolha da IA.
  const livre = falaDeIntervalo(frase);
  const proximo = pedeOProximo(frase);
  const serve = (f: FlightRow) =>
    (livre || combina(frase, dito, f, c)) &&
    (!proximo || Date.parse(f.departs_at) > Date.parse(c.now));
  let achadas = apontadas(e, c).filter(serve);
  const incerta = !achadas.length;
  const servem = c.viagens.filter(serve);
  // A IA não achou (o destino dito pode não existir) ou achou outra: mostra as que combinam
  // com o que o app leu, ou a da IA, sem afirmar que é a resposta.
  if (!achadas.length && !livre && (proximo || e.viagens.length || disseAlgo(dito)))
    achadas = proximo ? servem.slice(0, 1) : servem;
  if (!achadas.length && !proximo) achadas = apontadas(e, c);
  const lista = achadas.slice(0, MAX_LINHAS);
  if (!lista.length) return resposta("Não achei viagem marcada assim.", { link: TELAS.passagens });
  const linhas = lista.map((f) => {
    const codigo = c.passagens.get(f.booking_id)?.locator;
    const estado = checkinState(f, c.now).state;
    return [
      linhaDaViagem(f, c.now),
      !falaEmChegar(frase)
        ? ""
        : f.arrives_at
          ? `chega ${formatInZone(f.arrives_at, airportTimeZone(f.destination) ?? DEFAULT_TZ, c.now)}`
          : "essa é a hora de saída; a de chegada não está cadastrada",
      codigo ? `código ${codigo}` : "",
      estado === "open" ? "check-in aberto" : estado === "done" ? "check-in feito" : "",
    ]
      .filter(Boolean)
      .join(", ");
  });
  if (achadas.length > lista.length)
    linhas.push(`E mais ${achadas.length - lista.length}, em Passagens.`);
  // "Próximo voo para tal lugar" pode não ser o primeiro da lista: diz o que vem antes.
  if (proximo && servem[0] && !achadas.includes(servem[0]))
    linhas.push(`Antes dela: ${linhaDaViagem(servem[0], c.now)}.`);
  const texto = lista.length === 1 ? "Esta é a viagem:" : "Estas são as viagens:";
  return resposta(incerta ? "Não achei bem assim. Veja se é isto:" : texto, {
    linhas,
    link:
      lista.length === 1
        ? { href: `/app/passagens/${lista[0].booking_id}`, nome: "Abrir passagem" }
        : TELAS.passagens,
  });
}

function gastos(tudo: string, dito: Dito, agora: Dito, e: Entendido, c: Contexto): Decisao {
  const doMes = /^\d{4}-(0[1-9]|1[0-2])$/.test(e.periodo);
  if (!doMes && !/^\d{4}$/.test(e.periodo))
    return pergunta("Eu somo um mês ou um ano inteiro. Qual?");
  // "O ano de 2026", dito agora, vale mais que o mês dito antes.
  const meses = !doMes && agora.anos.length && !agora.meses.length ? [] : dito.meses;
  if (new Set(meses).size > 1 || new Set(dito.anos).size > 1)
    return pergunta("Um mês ou um ano de cada vez. Qual?");
  const ano = Number(e.periodo.slice(0, 4));
  // Mês sem ano é o mais recente que já começou.
  const [mes] = meses;
  const doAno =
    dito.anos[0] ??
    (mes ? Number(c.hoje.slice(0, 4)) - (mes > Number(c.hoje.slice(5, 7)) ? 1 : 0) : ano);
  if (ano !== doAno || (mes && (!doMes || mes !== Number(e.periodo.slice(5, 7)))))
    return pergunta("Fiquei em dúvida. De qual mês e ano?");

  const nome = doMes ? nomeDoMes(e.periodo) : e.periodo;
  const fora = otherCurrencyTotals(
    [...c.passagens.values()].filter((b) => b.purchased_on?.startsWith(e.periodo)),
  );
  const extras = [
    fora.length
      ? `Fora da soma, em outra moeda: ${fora.map((x) => formatMoney(x.cents, x.currency)).join("; ")}.`
      : "",
    pedeUmPedaco(tudo) ? `É o total de ${nome.toLowerCase()} inteiro.` : "",
    falaDeCompanhia(tudo) ? "É o total do período: aqui eu não separo por tipo ou companhia." : "",
  ];
  const responder = (texto: string, apoios: string[] = []) =>
    resposta(texto, { linhas: [...apoios, ...extras].filter(Boolean), link: TELAS.gastos });
  const nenhuma = `Nenhuma compra${fora.length ? " em reais" : ""} em ${nome.toLowerCase()}.`;
  if (doMes) {
    const m = c.meses.find((x) => x.month === e.periodo);
    return m
      ? responder(`${nome}: ${formatBRL(m.netCents)}.`, [apoioDoMes(m)])
      : responder(nenhuma);
  }
  const resumo = resumoDoAno(c.meses, e.periodo);
  return resumo
    ? responder(`${nome}: ${formatBRL(resumo.liquidoCents)}.`, [
        resumo.apoio,
        semValorDoAno(resumo),
      ])
    : responder(nenhuma);
}

function checkin(frase: string, tudo: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  const abertos = c.viagens.filter((f) =>
    ["open", "closed"].includes(checkinState(f, c.now).state),
  );
  if (temNegacao(frase)) return resposta("Certo: não anotei nenhum check-in.");
  const ditas = apontadas(e, c);
  const possiveis = abertos.filter((x) => combina(tudo, dito, x, c));
  const [f, outro] = ditas.length ? ditas : possiveis.length ? possiveis : abertos;
  if (!f) return resposta("Nenhum voo seu está com o check-in aberto agora.");
  if (outro) return pergunta("De qual voo? Um de cada vez, com o dia e a hora.");
  const voo = `${rota(f)}, ${quando(f, c.now)}`;
  const estado = checkinState(f, c.now);
  switch (estado.state) {
    case "none":
      return resposta(`${voo} é de ônibus: não tem check-in.`);
    case "done":
      return resposta(`O check-in de ${voo} já estava anotado.`);
    case "not_open":
      return resposta(
        `O check-in de ${voo} ainda não abriu, então não anotei. Abre ${quando({ ...f, departs_at: estado.opensAt }, c.now)}.`,
      );
    case "open":
    case "closed":
      // Vale na hora só se a frase aponta este e mais nenhum; senão, a pessoa confere.
      return possiveis.length === 1 && possiveis[0] === f && pedidoClaro(tudo, "checkin_feito")
        ? { tipo: "checkin", flightId: f.id, texto: `Anotei o check-in feito: ${voo}.` }
        : {
            tipo: "confirmar-checkin",
            flightId: f.id,
            texto: "Anotar o check-in feito neste?",
            linhas: [linhaDaViagem(f, c.now)],
          };
  }
}

function compra(tudo: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  if (falaDeOutraMoeda(tudo))
    return resposta("Compra em outra moeda eu não monto por aqui, para não gravar como reais.", {
      link: { href: "/app/passagens/nova", nome: "Preencher à mão" },
    });
  if (e.companhia === "nao_dita") return pergunta("De qual companhia? Ou foi ônibus?");
  if (!e.comprados.length || e.comprados.length > 6)
    return pergunta("De onde para onde, em que dia e a que horas?");
  if (e.valor !== null && !valorOk(e.valor)) return pergunta("Quanto custou, em reais?");
  if (e.milhas !== null && !(Number.isInteger(e.milhas) && e.milhas > 0 && e.milhas < 10_000_000))
    return pergunta("Quantas milhas foram?");
  if (e.comprados.some((t) => localDateTimeProblem(t.partida)))
    return pergunta("Em que dia e a que horas sai?");
  const dias = e.comprados.map((t) => t.partida.slice(0, 10));
  // O próximo dia 14 é o primeiro a partir de hoje: as opções são os próximos meses.
  const opcoes = proximosDias(c.hoje).map((d) => [d]);
  const temDia = combinaComODia(dito, dias, opcoes, "algum");
  const temDiaDaSemana = combinaComODiaDaSemana(dito, dias);
  const ditoDosDois = dito.datas.length > 0 && dito.diasDaSemana.length > 0;
  if (ditoDosDois ? !temDia && !temDiaDaSemana : !temDia || !temDiaDaSemana)
    return pergunta("Fiquei em dúvida sobre a data. Qual é o dia e o mês?");
  // "Comprei dia 20 para domingo": uma das datas é a da compra; a pessoa confere.
  const dataEmDuvida = !temDia || !temDiaDaSemana || !combinaComODia(dito, dias, opcoes);

  const atras = diasDesdeACompra(tudo);
  const compradaEm = addDays(c.hoje, -atras);
  const valor = e.valor === null ? "" : dinheiro(e.valor);
  const rascunho: BookingDraft = {
    locator: e.localizador.trim().toUpperCase(),
    airline: e.companhia,
    seller: e.vendedor.trim(),
    channel: e.milhas === null ? "airline" : "miles",
    amount: e.milhas === null ? valor : "",
    currency: "BRL",
    miles: e.milhas === null ? "" : String(e.milhas),
    taxes: e.milhas === null ? "" : valor,
    purchased_on: compradaEm,
    tag: "personal",
    status: "active",
    source: "text",
    notes: "",
    legs: e.comprados.map((t) => ({
      airline: e.companhia,
      flight_number: t.numero.trim(),
      origin: t.origem.trim().toUpperCase(),
      destination: t.destino.trim().toUpperCase(),
      departure_local: t.partida,
      arrival_local: t.chegada,
      passenger: "",
    })),
  };
  const lido = draftSchema.safeParse(rascunho);
  if (!lido.success)
    return resposta(
      `Não consegui montar a passagem: ${lido.error.issues[0]?.message ?? "confira os dados"}.`,
      { link: { href: "/app/passagens/nova", nome: "Preencher à mão" } },
    );
  const { flights } = rowsFromDraft(lido.data);
  if (flights.some((f) => Date.parse(f.departs_at) <= Date.parse(c.now)))
    return pergunta("Essa data já passou. Qual é o dia e o mês da viagem?");
  const repetido = c.viagens.find((v) =>
    flights.some(
      (f) =>
        cidadeDe(f.origin) === cidadeDe(v.origin) &&
        cidadeDe(f.destination) === cidadeDe(v.destination) &&
        Date.parse(f.departs_at) === Date.parse(v.departs_at),
    ),
  );
  if (repetido)
    return resposta(`Essa viagem já está cadastrada: ${linhaDaViagem(repetido, c.now)}.`, {
      link: { href: `/app/passagens/${repetido.booking_id}`, nome: "Abrir passagem" },
    });
  return {
    tipo: "confirmar-compra",
    texto: "Confira antes de salvar:",
    rascunho,
    linhas: [
      ...flights.map((f) =>
        linhaDaViagem({ ...f, id: "", booking_id: "", checkin_done: false }, c.now),
      ),
      ...(dataEmDuvida ? ["Você disse mais de uma data: confira o dia da viagem"] : []),
      e.milhas === null
        ? e.valor === null
          ? "Sem valor: fica fora da soma de gastos"
          : `Pago ${formatBRL(Math.round(e.valor * 100))}`
        : `${e.milhas.toLocaleString("pt-BR")} milhas${valor ? ` e R$ ${valor} de taxas` : ""}`,
      ...(rascunho.locator ? [`Código ${rascunho.locator}`] : []),
      ...(rascunho.seller ? [`Comprada em ${rascunho.seller}`] : []),
      `Data da compra: ${["hoje", "ontem", "anteontem"][atras]}, ${ddmm(compradaEm)}`,
    ],
  };
}

const proximosDias = (hoje: string) => Array.from({ length: 366 }, (_, i) => addDays(hoje, i));

function cancelamento(tudo: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  if (!c.viagens.length) return resposta("Você não tem viagem marcada para cancelar.");
  const ditas = apontadas(e, c);
  const ids = [...new Set(ditas.map((f) => f.booking_id))];
  if (ids.length !== 1 || !ditas.some((f) => combina(tudo, dito, f, c)))
    return pergunta("Qual viagem você cancelou? Diga o dia, como “a do dia 14/01”.");
  // A situação vale para a passagem inteira: com a ida já feita, cancelar apagaria a ida.
  if (c.comTrechoUsado.has(ids[0]))
    return resposta(
      "Essa passagem tem um trecho que você já fez, e aqui eu só marco a passagem inteira. Tire só o trecho cancelado na tela dela.",
      { link: { href: `/app/passagens/${ids[0]}/editar`, nome: "Editar passagem" } },
    );
  const trechos = c.viagens.filter((f) => f.booking_id === ids[0]);
  return {
    tipo: "confirmar-cancelamento",
    bookingId: ids[0],
    texto:
      trechos.length > 1
        ? "Marcar a passagem inteira como cancelada? Ela tem mais de um trecho:"
        : "Marcar como cancelada?",
    linhas: [
      ...trechos.map((f) => linhaDaViagem(f, c.now)),
      "Só muda aqui no app; na companhia é com você",
    ],
  };
}

function alvo(frase: string, e: Entendido, c: Contexto): Decisao {
  if (!c.monitores.length)
    return resposta("Você ainda não tem monitor de preço ligado.", {
      link: { href: "/app/monitor/novo", nome: "Novo monitor" },
    });
  if (e.valor === null || !valorOk(e.valor) || falaDeOutraMoeda(frase))
    return pergunta("Avisar abaixo de quantos reais?");
  const lista = [...new Set(e.monitores.flatMap((m) => doCodigo("m", m, c.monitores) ?? []))];
  if (!lista.length) return pergunta("De qual trecho: a ida, a volta ou os dois?");
  const cents = Math.round(e.valor * 100);
  return {
    tipo: "confirmar-alvo",
    ids: lista.map((m) => m.id),
    cents,
    texto: "Mudar o preço-alvo?",
    linhas: lista.map((m) => {
      const perto = nearThreshold({ ...m, target_cents: cents });
      return [
        `${rota(m)} (${describeRule(m.rule)}): de ${reaisCurtos(m.target_cents)} para ${reaisCurtos(cents)}`,
        perto > cents ? `avisa “perto do alvo” até ${reaisCurtos(perto)}` : "",
      ]
        .filter(Boolean)
        .join("; ");
    }),
  };
}
