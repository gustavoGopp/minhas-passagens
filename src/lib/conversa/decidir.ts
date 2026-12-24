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
  falaDeCompanhia,
  falaDeIntervalo,
  falaDeOutraMoeda,
  oQueDisse,
  pedeOProximo,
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
  | { tipo: "checkin"; texto: string; flightId: string }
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
      return semana(dito, e, c);
    case "ver_viagens":
      return viagens(frase, dito, e, c);
    case "ver_gastos":
      return gastos(tudo, dito, oQueDisse(frase, "", c.hoje), e, c);
    case "checkin_feito":
      return checkin(dito, e, c);
    case "comprei":
      return compra(tudo, dito, e, c);
    case "cancelei":
      return cancelamento(dito, e, c);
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

/** A semana é a que a pessoa disse? "sem-data": ela não disse uma data que o app reconheça. */
function conferirSemana(d: Dito, s: Semana, c: Contexto): "bate" | "nao-bate" | "sem-data" {
  const dias = diasDaSemana(s);
  const opcoes = (c.semanas ?? []).map((x) => diasDaSemana(x).filter((dia) => dia >= c.hoje));
  if (!combinaComODia(d, dias, opcoes)) return "nao-bate";
  if (d.semana !== null && !dias.includes(addDays(c.hoje, 7 * d.semana))) return "nao-bate";
  return d.datas.length || d.semana !== null ? "bate" : "sem-data";
}

function semana(dito: Dito, e: Entendido, c: Contexto): Decisao {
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
  const pernas = todas.filter(([q]) => e.trechos === q || !["ida", "volta"].includes(e.trechos));

  if (e.acao === "vou_viajar") {
    const marcadas = pernas.flatMap(([q, p]) => (p?.tipo === "sem-viagem" ? [{ q, p }] : []));
    if (!marcadas.length) return resposta(`Nada a desfazer na ${nome}: não estava marcada.`);
    // Tirar a marca vale na hora: sem data dita, só quando não há outra semana marcada.
    const outras = c.semanas.filter((x) => [x.ida, x.volta].some((p) => p?.tipo === "sem-viagem"));
    if (conferida === "sem-data" && outras.length > 1)
      return pergunta("Qual semana? Diga um dia dela, como “semana do dia 14/01”.");
    return {
      tipo: "desmarcar",
      ids: [...new Set(marcadas.flatMap(({ p }) => p.marcas))],
      texto: `Desmarquei a ${marcadas.map(({ q }) => q).join(" e a ")} da ${nome}. Volto a cobrar e a avisar preço.`,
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
  // "A semana do carnaval": quem achou a data foi a IA, então a pessoa confere antes.
  if (conferida === "sem-data")
    return {
      tipo: "confirmar-semana",
      ...marca,
      texto: `Marcar que você não viaja na ${nome}?`,
      linhas: [...faltam.map(({ q, p }) => `${maiuscula(q)}: ${datasOu(p.datas)}`), ...notas],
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
/** O trecho combina com o dia, a hora e o sentido que a pessoa disse? */
function combina(d: Dito, f: FlightRow, c: Contexto) {
  const dia = diaDa(f);
  const sentido = sentidoDe(f, c);
  return (
    combinaComODia(
      d,
      [dia],
      c.viagens.map((v) => [diaDa(v)]),
    ) &&
    combinaComODiaDaSemana(d, [dia]) &&
    combinaComAHora(d, partidaLocal(f)) &&
    (!d.sentido || !sentido || d.sentido === sentido) &&
    (d.semana === null || naSemana(f, addDays(c.hoje, 7 * d.semana)))
  );
}
const domingoDe = (dia: string) => addDays(dia, -weekday(dia));
const naSemana = (f: FlightRow, dia: string) => domingoDe(diaDa(f)) === domingoDe(dia);

/** Quantas viagens cabem na resposta. */
const MAX_LINHAS = 12;

function viagens(frase: string, dito: Dito, e: Entendido, c: Contexto): Decisao {
  // Dia de uma semana ou de um intervalo não é o dia da viagem: aí vale a escolha da IA.
  const livre = falaDeIntervalo(frase) || (/semana/i.test(frase) && dito.datas.length > 0);
  const serve = (f: FlightRow) =>
    (livre || combina(dito, f, c)) &&
    (!pedeOProximo(frase) || Date.parse(f.departs_at) > Date.parse(c.now));
  const achadas = apontadas(e, c).filter(serve);
  if (e.viagens.length && !achadas.length && c.viagens.some(serve))
    return pergunta("Fiquei em dúvida sobre a viagem. Qual é o dia dela?");
  const lista = achadas.slice(0, MAX_LINHAS);
  if (!lista.length) return resposta("Não achei viagem marcada assim.", { link: TELAS.passagens });
  const linhas = lista.map((f) => {
    const codigo = c.passagens.get(f.booking_id)?.locator;
    const estado = checkinState(f, c.now).state;
    return [
      linhaDaViagem(f, c.now),
      codigo ? `código ${codigo}` : "",
      estado === "open" ? "check-in aberto" : estado === "done" ? "check-in feito" : "",
    ]
      .filter(Boolean)
      .join(", ");
  });
  if (achadas.length > lista.length)
    linhas.push(`E mais ${achadas.length - lista.length}, em Passagens.`);
  return resposta(lista.length === 1 ? "Esta é a viagem:" : "Estas são as viagens:", {
    linhas,
    link:
      lista.length === 1
        ? { href: `/app/passagens/${lista[0].booking_id}`, nome: "Abrir passagem" }
        : TELAS.passagens,
  });
}

function gastos(tudo: string, dito: Dito, agora: Dito, e: Entendido, c: Contexto): Decisao {
  const doMes = /^\d{4}-(0[1-9]|1[0-2])$/.test(e.periodo);
  if (!doMes && !/^\d{4}$/.test(e.periodo)) return pergunta("De qual mês ou ano?");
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

function checkin(dito: Dito, e: Entendido, c: Contexto): Decisao {
  const abertos = c.viagens.filter((f) =>
    ["open", "closed"].includes(checkinState(f, c.now).state),
  );
  const ditas = apontadas(e, c);
  // Vale na hora: com mais de um aberto, a frase tem de apontar um só, não a IA sozinha.
  const possiveis = abertos.filter((x) => combina(dito, x, c));
  const [f, outro] = ditas.length ? ditas : possiveis.length ? possiveis : abertos;
  if (!f) return resposta("Nenhum voo seu está com o check-in aberto agora.");
  if (outro || possiveis.length > 1 || !combina(dito, f, c))
    return pergunta("De qual voo? Diga o dia e a hora, como “o de 14/01 às 7h”.");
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
      return { tipo: "checkin", flightId: f.id, texto: `Anotei o check-in feito: ${voo}.` };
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
  if (
    !combinaComODia(
      dito,
      dias,
      proximosDias(c.hoje).map((d) => [d]),
    ) ||
    !combinaComODiaDaSemana(dito, dias)
  )
    return pergunta("Fiquei em dúvida sobre a data. Qual é o dia e o mês?");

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

function cancelamento(dito: Dito, e: Entendido, c: Contexto): Decisao {
  if (!c.viagens.length) return resposta("Você não tem viagem marcada para cancelar.");
  const ditas = apontadas(e, c);
  const ids = [...new Set(ditas.map((f) => f.booking_id))];
  if (ids.length !== 1 || !ditas.some((f) => combina(dito, f, c)))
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
