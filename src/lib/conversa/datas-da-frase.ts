/**
 * O que a pessoa escreveu, lido sem IA, para conferir o que a IA entendeu: datas, horas,
 * ida ou volta e moeda. Se ela disse "dia 14" e a IA escolheu outro dia, o app pergunta em
 * vez de gravar. O que esta leitura não reconhece fica de fora, e quem chama decide se
 * pede confirmação. Lógica pura.
 */
import { addDays, weekday } from "@/lib/holidays/dates";

const MESES = [
  "janeiro",
  "fevereiro",
  "marco",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const UNIDADES = ["um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove"];
const DE_DEZ_A_VINTE =
  "dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove vinte".split(" ");
/** Os números por extenso até 31: o ditado às vezes escreve "dia quatorze". */
const POR_EXTENSO = new Map<string, number>([
  ["primeiro", 1],
  ["catorze", 14],
  ...UNIDADES.map((u, i): [string, number] => [u, i + 1]),
  ...DE_DEZ_A_VINTE.map((u, i): [string, number] => [u, i + 10]),
  ...UNIDADES.map((u, i): [string, number] => [`vinte e ${u}`, i + 21]),
  ["trinta", 30],
  ["trinta e um", 31],
]);
const EXTENSO = [...POR_EXTENSO.keys()].sort((a, b) => b.length - a.length).join("|");

/** Minúsculas, sem acento, com número e mês abreviado por inteiro. */
export function simples(s: string) {
  let t = s
    .toLowerCase()
    .replace(/(\d)[ºª°]/g, "$1")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const numero = (_: string, antes: string, n: string) => `${antes}${POR_EXTENSO.get(n)}`;
  t = t.replace(new RegExp(`\\b(dias? |semana d[oe] |das |as )(${EXTENSO})\\b`, "g"), numero);
  t = t.replace(new RegExp(`(\\d(?:,| e| a| ou) )(${EXTENSO})\\b`, "g"), numero);
  t = t.replace(new RegExp(`()\\b(${EXTENSO})(?= de (?:${MESES.join("|")})\\b)`, "g"), numero);
  return t.replace(
    /\b(\d{1,2})(?: de)? (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b/g,
    (_, dia: string, mes: string) => `${dia} de ${MESES.find((m) => m.startsWith(mes))}`,
  );
}

interface Citada {
  dia: number;
  mes: number | null;
}
interface Hora {
  /** "das 7" pode ser 7 ou 19. */
  horas: number[];
  minuto: number | null;
}
export interface Dito {
  datas: Citada[];
  meses: number[];
  anos: number[];
  /** 0: esta semana; 1: a semana que vem. */
  semana: 0 | 1 | null;
  diasDaSemana: number[];
  horas: Hora[];
  sentido: "ida" | "volta" | null;
}

function lerDatas(texto: string, hoje: string) {
  const datas: Citada[] = [];
  const anos: number[] = [];
  const nota = (dia: string, mes: number | null) => {
    const d = Number(dia);
    if (d >= 1 && d <= 31 && (mes === null || (mes >= 1 && mes <= 12))) datas.push({ dia: d, mes });
  };
  // Cada data lida sai do texto, para não contar duas vezes.
  let t = texto.replace(
    /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/g,
    (_, dia: string, mes: string, ano?: string) => {
      nota(dia, Number(mes));
      if (ano) anos.push(Number(ano) % 100 === Number(ano) ? 2000 + Number(ano) : Number(ano));
      return " ";
    },
  );
  t = t.replace(
    new RegExp(`\\b(\\d{1,2}) de (${MESES.join("|")})\\b`, "g"),
    (_, dia: string, mes: string) => {
      nota(dia, MESES.indexOf(mes) + 1);
      return " ";
    },
  );
  t = t.replace(/\b(\d{1,2}) do (?:mes )?(\d{1,2})\b/g, (_, dia: string, mes: string) => {
    nota(dia, Number(mes));
    return " ";
  });
  const relativa = (dias: number) => {
    const d = addDays(hoje, dias);
    nota(d.slice(8, 10), Number(d.slice(5, 7)));
    return " ";
  };
  t = t.replace(/\b(depois de )?amanha\b/g, (_, depois?: string) => relativa(depois ? 2 : 1));
  // "Hoje" solto costuma ser o dia em que ela fez algo, não o da viagem.
  t = t.replace(/\b(?:de|voos?|onibus|viagem|viagens|viajo) hoje\b/g, () => relativa(0));
  const N = String.raw`\d{1,2}(?!\d|[:.,]\d|h|%| horas| reais| mil)`;
  const lista = new RegExp(
    `\\b(?:dias?|semana d[oe]|[ao] d[oe]) (${N}(?:(?:,| e| a| ou)(?: d[oe])?(?: dia)? ${N})*)`,
    "g",
  );
  for (const m of t.matchAll(lista)) for (const n of m[1].match(/\d+/g) ?? []) nota(n, null);
  return { datas, anos };
}

function lerHoras(t: string): Hora[] {
  const achadas = [
    ...t.matchAll(
      /\b(\d{1,2})(?::(\d{2})h?\b|h(\d{2})?\b| horas\b)(?: da (manha|tarde|noite)\b)?/g,
    ),
    ...t.matchAll(
      /\b(?:as|das) (\d{1,2})()()(?![\d:h]| horas)(?! (?!(?:para|pra|pro|de|da|do|e|ja|na|no)\b)[a-z])(?: da (manha|tarde|noite)\b)?/g,
    ),
  ];
  // Só "o voo da manhã": "fiz o check-in de manhã" é a hora em que ela fez.
  const turno = /\b(?:voos?|onibus|viagem|viagens|o) (?:da|de) (manha|tarde|noite)\b/.exec(t);
  if (!achadas.length && turno) {
    const [de, ate] = { manha: [0, 11], tarde: [12, 17], noite: [18, 23] }[turno[1]] ?? [0, 23];
    return [{ horas: Array.from({ length: ate - de + 1 }, (_, i) => de + i), minuto: null }];
  }
  return achadas.flatMap((m) => {
    const h = Number(m[1]);
    if (h > 23) return [];
    const minuto = m[2] || m[3];
    const tarde = h < 12 ? h + 12 : h;
    const horas = m[4] === "manha" ? [h] : m[4] ? [tarde] : [...new Set([h, tarde])];
    return [{ horas, minuto: minuto ? Number(minuto) : null }];
  });
}

const FALADA = new RegExp(
  `\\b(?:as|pras) (\\d{1,2}|${EXTENSO})(?:(?: horas)?(?: e |:|h)(\\d{2}|meia|${EXTENSO}))?(?: horas|h)? da (manha|tarde|noite)\\b`,
);
/** "Pras nove e dez da manhã" é 09:10; null se a hora não foi dita ou pode ser duas. */
export function horaClara(frase: string): string | null {
  const t = simples(frase);
  const escrever = (h: number, min: number) =>
    h > 23 || min > 59 ? null : `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  const [, hora, minuto, turno] = FALADA.exec(t) ?? [];
  if (hora) {
    const n = (x: string) => POR_EXTENSO.get(x) ?? Number(x);
    const h = n(hora);
    const min = minuto === "meia" ? 30 : minuto ? n(minuto) : 0;
    // "Doze da noite" é meia-noite de que dia? Melhor perguntar.
    if (h === 12 && turno !== "tarde") return null;
    return escrever(turno !== "manha" && h < 12 ? h + 12 : h, min);
  }
  const lidas = lerHoras(t);
  return lidas.length === 1 && lidas[0].horas.length === 1
    ? escrever(lidas[0].horas[0], lidas[0].minuto ?? 0)
    : null;
}

const SOLTA_ANTES = new RegExp(
  `\\bdia (\\d{1,2})\\b(?!/| de | do )\\D*\\b(\\d{1,2}) de (${MESES.join("|")})\\b`,
);
/**
 * "A semana do dia 17 nem a do dia 7 de fevereiro": o 17 vem antes do 7, então fevereiro é só
 * da segunda data. Em "dia 10 e dia 17 de fevereiro" o mês vale para as duas.
 */
function mesSoDaSegunda(t: string): number | null {
  const [, solta, comMes, mes] = SOLTA_ANTES.exec(t) ?? [];
  const umaVez = t.split(mes).length === 2;
  return mes && umaVez && Number(solta) > Number(comMes) ? MESES.indexOf(mes) + 1 : null;
}

/** Lê uma frase só. */
function ler(frase: string, hoje: string): Dito {
  // "A segunda semana", "minha segunda viagem": aí não é o dia da semana.
  const t = simples(frase).replace(
    /\b(segunda|quarta|quinta|sexta) (?=semana|quinzena|viagem|vez|metade|parte|passagem)/g,
    "",
  );
  const tem = (r: RegExp) => r.test(t);
  const palavra = (p: string) => new RegExp(`\\b${p}\\b`).test(t);
  const { datas, anos } = lerDatas(t, hoje);
  const foraDaLista = mesSoDaSegunda(t);
  const meses = MESES.flatMap((m, i) => (palavra(m) && i + 1 !== foraDaLista ? [i + 1] : []));
  const [ano, mes] = [Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7))];
  const mesRelativo = (n: number) => {
    const total = ano * 12 + mes - 1 + n;
    meses.push((total % 12) + 1);
    anos.push(Math.floor(total / 12));
  };
  if (tem(/\b(mes que vem|proximo mes|mes seguinte)\b/)) mesRelativo(1);
  if (tem(/\b(este|esse|neste|nesse|deste|desse) mes\b/)) mesRelativo(0);
  if (tem(/\b(mes passado|ultimo mes)\b/)) mesRelativo(-1);
  if (tem(/\bano passado\b/)) anos.push(ano - 1);
  if (tem(/\b(este|esse|neste|nesse|deste|desse) ano\b/)) anos.push(ano);
  if (tem(/\bano que vem\b/)) anos.push(ano + 1);
  for (const m of t.matchAll(/\b(?:de|em|ano) (20\d{2})\b(?! reais)/g)) anos.push(Number(m[1]));
  const [estaSemana, queVem] = [
    tem(/\b(esta|essa|nesta|nessa|desta|dessa) semana\b/),
    tem(/\b(semana que vem|proxima semana)\b/) || tem(/semana e (n?a) (proxima|outra)\b/),
  ];
  const [ida, volta] = [palavra("ida"), palavra("volta")];
  return {
    datas,
    meses,
    anos,
    // As duas semanas juntas não são uma só: fica sem semana dita.
    semana: estaSemana === queVem ? null : queVem ? 1 : 0,
    diasDaSemana: DIAS.flatMap((d, i) => (palavra(d) ? [i] : [])),
    // "Chega às 20h" não é a hora da partida, a única que o app confere.
    horas: tem(/\bcheg/) ? [] : lerHoras(t),
    sentido: ida === volta ? null : ida ? "ida" : "volta",
  };
}

/** Há na frase alguma data, hora ou sentido? */
export const disseAlgo = (d: Dito) =>
  d.semana !== null ||
  d.sentido !== null ||
  [d.datas, d.meses, d.anos, d.diasDaSemana, d.horas].some((x) => x.length > 0);

/** A resposta manda sobre o que foi dito antes; o que ela não diz continua valendo. */
function juntar(antes: Dito, d: Dito): Dito {
  if (!disseAlgo(d)) return antes;
  const { horas, sentido } = d;
  if (d.datas.length || d.semana !== null) return { ...d, sentido: sentido ?? antes.sentido };
  return {
    semana: antes.semana,
    datas: d.meses.length ? antes.datas.map((x) => ({ ...x, mes: null })) : antes.datas,
    meses: d.meses.length ? d.meses : antes.meses,
    anos: d.anos.length ? d.anos : antes.anos,
    diasDaSemana: d.diasDaSemana.length ? d.diasDaSemana : antes.diasDaSemana,
    horas,
    sentido: sentido ?? antes.sentido,
  };
}

/** O que a pessoa disse, somando as frases anteriores quando ela responde a uma pergunta. */
export const oQueDisse = (frase: string, antes: string, hoje: string): Dito =>
  [...antes.split(/\. |\n/), frase].map((f) => ler(f, hoje)).reduce(juntar);

const casa = (c: Citada, d: Dito, data: string) => {
  const [ano, mes, dia] = data.split("-").map(Number);
  if (dia !== c.dia || (d.anos.length && !d.anos.includes(ano))) return false;
  if (c.mes !== null) return c.mes === mes;
  return !d.meses.length || d.meses.includes(mes);
};

/**
 * As datas escolhidas combinam com tudo o que a pessoa disse? Sem data na frase, sim.
 * `modo`: todo dia citado precisa estar entre as escolhidas, ou basta um. Dia sem mês vale
 * para a primeira opção da lista que o contém ("dia 14" é o próximo dia 14).
 * `opcoes`: as datas de cada opção, em ordem.
 */
export function combinaComODia(
  d: Dito,
  escolhidas: string[],
  opcoes: string[][],
  modo: "todos" | "algum" = "todos",
): boolean {
  if (!d.datas.length)
    return (
      (!d.meses.length || escolhidas.some((x) => d.meses.includes(Number(x.slice(5, 7))))) &&
      (!d.anos.length || escolhidas.some((x) => d.anos.includes(Number(x.slice(0, 4)))))
    );
  const bate = (c: Citada) => {
    if (!escolhidas.some((x) => casa(c, d, x))) return false;
    if (c.mes !== null || d.meses.length) return true;
    const primeira = opcoes.find((datas) => datas.some((x) => casa(c, d, x)));
    return !primeira || escolhidas.some((x) => primeira.includes(x));
  };
  return modo === "todos" ? d.datas.every(bate) : d.datas.some(bate);
}

/** Algum dia da semana dito está entre as datas? Sem dia da semana, sim. */
export const combinaComODiaDaSemana = (d: Dito, datas: string[]) =>
  !d.diasDaSemana.length || datas.some((x) => d.diasDaSemana.includes(weekday(x)));

/** `local`: "YYYY-MM-DDTHH:mm". Sem hora na frase, sim. */
export function combinaComAHora(d: Dito, local: string): boolean {
  const [h, m] = local.slice(11, 16).split(":").map(Number);
  return (
    !d.horas.length ||
    d.horas.some((x) => x.horas.includes(h) && (x.minuto === null || x.minuto === m))
  );
}

/** "Entre", "de 10 a 15"…: a data dita é um limite, não o dia da viagem. */
export const falaDeIntervalo = (frase: string) =>
  /\b(entre|ate|depois|antes|a partir|desde)\b|\d (a|ao) (dia )?\d/.test(simples(frase));

/** "Ainda não fiz". */
export const temNegacao = (frase: string) => /\b(nao|nunca|nem|sem)\b/.test(simples(frase));

/** Palavras que só dizem quando, qual trecho ou qual companhia. */
const NEUTRAS = [
  "eu a o na no nas da do de dia semana mes que vem proxima proximo esta essa nesta nessa",
  "este esse neste nesse ida volta amanha",
  ...MESES,
].join(" ");
/** Só no check-in: num "não viajo", falam de um voo, e não da semana. */
const DO_VOO = [
  "os nos das voo hoje manha tarde noite h horas azul gol latam tam feira",
  ...DIAS,
].join(" ");
const DO_PEDIDO = {
  nao_viajo: {
    precisa: /\bnao (vou viajar|viajo|vou|volto)\b/,
    valem: "nao vou viajar viajo volto",
  },
  vou_viajar: { precisa: /\b(vou viajar|viajo)\b/, valem: "vou viajar viajo sim" },
  checkin_feito: { precisa: /\b(fiz|feito)\b/, valem: `ja fiz feito check in checkin ${DO_VOO}` },
};
/**
 * A frase diz só o pedido, e com todas as letras? É o que deixa gravar na hora: qualquer
 * palavra fora da lista ("quero fazer", "sem mala", "depois do dia") pede o toque antes.
 */
export function pedidoClaro(frase: string, acao: keyof typeof DO_PEDIDO): boolean {
  const t = simples(frase);
  const { precisa, valem } = DO_PEDIDO[acao];
  const palavras = t.match(/[a-z]+/g) ?? [];
  const permitidas = new Set(`${valem} ${NEUTRAS}`.split(" "));
  return (
    precisa.test(t) &&
    (acao !== "checkin_feito" || /\bcheck/.test(t)) &&
    // Uma vez só: "não viajo dia 14, viajo dia 15" são duas coisas.
    !/\b(nao|vou|viaj\w+|volto)\b/.test(acao === "vou_viajar" ? "" : t.replace(precisa, "")) &&
    !t.includes("?") &&
    !falaDeIntervalo(frase) &&
    palavras.every((p) => permitidas.has(p))
  );
}

/** Fala da volta com verbo ("não volto"), que `sentido` não lê. */
export const falaEmVoltar = (frase: string) => /\bvolt(o|ar|arei|ei)\b/.test(simples(frase));

const COMPANHIAS: [string, RegExp][] = [
  ["AD", /\bazul\b/],
  ["G3", /\bgol\b/],
  ["LA", /\b(latam|tam)\b/],
  ["BUS", /\b(onibus|buser)\b/],
];
export function companhiasDitas(frase: string): string[] {
  const t = simples(frase);
  return COMPANHIAS.flatMap(([codigo, nome]) => (nome.test(t) ? [codigo] : []));
}

/** Dólar, euro e outras: o app não troca moeda. */
export const falaDeOutraMoeda = (frase: string) =>
  /\b(dolar|dolares|euros?|libras?|pesos|guaranis?|soles|usd|eur|gbp|ars|clp|francos?|ienes?)\b|us\$|u\$|[€£¥]/.test(
    simples(frase),
  );

/** Quantos dias atrás ela disse que comprou. */
export function diasDesdeACompra(frase: string): number {
  const t = simples(frase);
  return /\b(anteontem|antes de ontem)\b/.test(t) ? 2 : /\bontem\b/.test(t) ? 1 : 0;
}

/** "Que horas chego?" */
export const falaEmChegar = (frase: string) => /\bcheg/.test(simples(frase));

/** "Quanto custou?", "está cara?". */
export const falaDePreco = (frase: string) =>
  /\b(quanto|precos?|valor(es)?|car[oa]s?|barat[oa]s?|custou|custa|pagu?e?i|pago)\b|r\$/.test(
    simples(frase),
  );

const CENTENAS: Record<string, number> = {
  cem: 100,
  cento: 100,
  duzentos: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
  seiscentos: 600,
  setecentos: 700,
  oitocentos: 800,
  novecentos: 900,
};
const DEZENAS = "vinte trinta quarenta cinquenta sessenta setenta oitenta noventa".split(" ");
const PALAVRA_DE_NUMERO = new Map<string, number>([
  ...Object.entries(CENTENAS),
  ...DEZENAS.map((d, i): [string, number] => [d, 20 + i * 10]),
  ...UNIDADES.map((u, i): [string, number] => [u, i + 1]),
  ...DE_DEZ_A_VINTE.map((u, i): [string, number] => [u, i + 10]),
  ["uma", 1],
  ["duas", 2],
  ["catorze", 14],
  ["primeiro", 1],
]);

/** Todo número da frase, em algarismo ou por extenso ("duzentos e sessenta" dá 260, 200 e 60). */
export function numerosDitos(frase: string): Set<number> {
  const achados = new Set<number>();
  let soma = 0;
  const fecha = () => {
    if (soma) achados.add(soma);
    soma = 0;
  };
  for (const p of simples(frase).match(/\d+|[a-z]+/g) ?? []) {
    // Só número por extenso se soma: "20/01" não é 21.
    if (/^\d/.test(p)) {
      fecha();
      achados.add(Number(p));
      continue;
    }
    const n = PALAVRA_DE_NUMERO.get(p);
    if (n === undefined) {
      if (p !== "e") fecha();
      continue;
    }
    achados.add(n);
    // "Cento e vinte": cada parte é menor que a anterior; senão, é outro número.
    if (soma && (soma % 100 === 0 ? n >= 100 : soma % 10 !== 0 || n >= 10)) fecha();
    soma += n;
  }
  fecha();
  return achados;
}

export function mesesDitos(frase: string) {
  // "Isso eu não marco" é o verbo, não o mês.
  const t = simples(frase.replace(/(^|\s)(eu|n[ãa]o|nem|j[áa]) marco\b/gi, " "));
  return MESES.flatMap((m, i) => (new RegExp(`\\b${m}\\b`).test(t) ? [i + 1] : []));
}
export const diasDaSemanaDitos = (frase: string) =>
  DIAS.flatMap((d, i) => (new RegExp(`\\b${d}s?\\b`).test(simples(frase)) ? [i] : []));
