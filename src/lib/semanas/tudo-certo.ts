/**
 * A frase do Início: "Tudo certo até 23/01", o que falta, ou a dúvida quando o app não
 * conseguiu ler o e-mail (tabela aprovada pelo dono em 24/12, em `tudo-certo.test.ts`).
 * Lógica pura, em cima de `proximasSemanas`.
 */
import { addDays, diffDays } from "@/lib/holidays/dates";
import { cidadeDe, diaDaPartida } from "@/lib/prices/resolvidas";
import { isBus } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";
import { linhasDoOnibus, type Conselheiro, type Conselho, type LinhaDoOnibus } from "./conselho";
import type { TrechoDaSemana } from "./sem-viagem";
import { SEMANAS_A_FRENTE, type Perna, type PrecoVisto, type Semana } from "./semanas";
import { enderecoDoTrecho } from "./trecho";
import type { VoltaAtrasada } from "./volta-atrasada";
import { datasOu, ddmm, precoEmPalavras, quandoFoiVisto } from "./textos";

/** O trecho que falta vira a frase principal a partir desta distância. */
export const DIAS_DO_ALERTA = 14;
/** Leitura do e-mail mais velha que isto não sustenta o "Tudo certo". */
export const HORAS_DA_LEITURA = 12;

/** A compra a até 3 dias do trecho é a daquela semana: o mesmo sentido só volta em 7. */
const DIAS_PERTO = 3;
const IMPORTAR = "/app/nova?jeito=gmail";

/** Um trecho lido do e-mail que espera a confirmação da pessoa. */
export interface Achado {
  de: string;
  para: string;
  dia: string;
}

/** A passagem deste trecho já está no e-mail? */
export const achadoDoTrecho = (
  achados: Achado[],
  t: TrechoDaSemana,
  naJanela = (dia: string) => Math.abs(diffDays(t.dia, dia)) <= DIAS_PERTO,
) => achados.find((a) => naJanela(a.dia) && cidadeDe(a.de) === t.de && cidadeDe(a.para) === t.para);

export interface EntradaDaFrase {
  semanas: Semana[];
  /** A volta cujos dias passaram sem compra. */
  volta?: VoltaAtrasada | null;
  /** Problemas em viagens já compradas, com o dia da viagem (YYYY-MM-DD). */
  problemas: { dia: string; motivo: string; href: string; chave: string }[];
  /** Comprar, esperar ou ir de ônibus, no trecho que falta. */
  conselhoDe?: Conselheiro;
  /** Trechos lidos do e-mail que esperam a confirmação da pessoa. */
  achados: Achado[];
  /** `lidoAte`: até quando o app garante que leu tudo o que chegou. */
  gmail: {
    estado: "sem-gmail" | "desconectado" | "ligado";
    lidoAte: string | null;
    /** Por que a leitura parou, quando depende da pessoa. */
    espera?: "custo" | "erro" | null;
  };
  /** E-mails que o app não conseguiu abrir, e quando chegou o mais novo. */
  naoLidos: { total: number; recebidoEm: string | null };
  now: string;
  timeZone: string;
}

export type AcaoDaFrase =
  | { tipo: "comprar" | "ver-trecho" | "conferir" | "reconectar" | "ja-comprei"; href: string }
  | { tipo: "nao-viajo" | "ja-voltei"; trecho: TrechoDaSemana; soltar: string[] };

export interface FraseDoInicio {
  tipo: "certo" | "falta" | "achei" | "confira" | "nao-sei" | "desconectado";
  titulo: string;
  linhas: string[];
  /** De quando é a certeza; null quando não há. */
  prova: string | null;
  acoes: AcaoDaFrase[];
  aviso: { texto: string; href: string } | null;
  /** O que "Precisa de você" não precisa repetir. */
  jaDisse: JaDisse;
  /** O trecho da frase "Falta...", com o preço dele; a primeira linha diz o mesmo em palavras. */
  /** Os trechos de feriado em que o ônibus não pode esperar, menos o da frase. */
  onibus: LinhaDoOnibus[];
  /** O que fazer com o trecho da frase "Falta...". */
  conselho?: Conselho;
  falta?: { qual: "ida" | "volta"; dia: string; preco: PrecoVisto; visto: string | null };
}

export interface JaDisse {
  /** O problema contado na frase: a chave da linha dele em `pendencias`. */
  problema: string | null;
  /**
   * Os trechos que a frase diz que faltam, ou marcados com "Não viajo": o voo que vem
   * antes e a cidade aonde o trecho leva.
   */
  trechos: { depoisDe: string; para: string }[];
}

type Falta = Extract<Perna, { tipo: "falta" }> & {
  qual: "ida" | "volta";
  /** O voo da rotina que vem antes do trecho que falta. */
  depoisDe: string | null;
  /** Os dias já passaram: o dia da ida e o endereço para cadastrar a passagem. */
  passou?: { desde: string; comprei: string };
};
type Comprada = Extract<Perna, { tipo: "comprada" }>;

const trechoFalta = (f: Falta) => `a ${f.qual} de ${datasOu(f.datas)}`;

/** Os trechos comprados que ainda não saíram e os que faltam, na ordem das semanas. */
function pelaFrente(semanas: Semana[]): (Comprada | Falta)[] {
  let anterior: string | null = null;
  return semanas.flatMap((s) =>
    (["ida", "volta"] as const).flatMap((qual): (Comprada | Falta)[] => {
      const p = s[qual];
      const depoisDe = anterior;
      anterior = p?.tipo === "comprada" ? p.voo.id : null;
      if (p?.tipo === "comprada") return p.passou ? [] : [p];
      return p?.tipo === "falta" ? [{ ...p, qual, depoisDe }] : [];
    }),
  );
}

/** A volta que passou sem compra é a primeira coisa que falta. */
function daVolta(v: EntradaDaFrase["volta"]): Falta[] {
  return v?.tipo === "falta"
    ? [{ ...v, qual: "volta", preco: null, passou: { desde: v.desde, comprei: v.comprei } }]
    : [];
}

const jaVoltei = (f: Falta): AcaoDaFrase[] =>
  f.passou ? [{ tipo: "ja-voltei", trecho: f.trecho, soltar: f.soltar }] : [];

function acoesDaFalta(f: Falta, conselho: Conselho | null): AcaoDaFrase[] {
  if (f.passou) return [...jaVoltei(f), { tipo: "ja-comprei", href: f.passou.comprei }];
  return [
    f.preco?.comprar && (!conselho || conselho.tipo === "comprar")
      ? { tipo: "comprar", href: f.preco.comprar }
      : { tipo: "ver-trecho", href: enderecoDoTrecho(f.qual, f.trecho.dia) },
    { tipo: "nao-viajo", trecho: f.trecho, soltar: f.soltar },
  ];
}

/** O preço do trecho que falta ou, na volta que passou, os dias dela. */
function comoFalta({ passou, datas, preco }: Falta, now: string, timeZone: string): string {
  if (passou) {
    const dias = datas.map(ddmm);
    return dias.length > 1
      ? `Os dias ${dias.slice(0, -1).join(", ")} e ${dias.at(-1)} passaram e não vi a compra.`
      : `O dia ${dias[0]} passou e não vi a compra.`;
  }
  if (!preco) return "Sem preço ainda.";
  const hoje = quandoFoiVisto(preco.vistoEm, now, timeZone) ? [] : ["visto hoje"];
  return `${[precoEmPalavras(preco, now, timeZone), ...hoje].join(", ")}.`;
}

function quandoLeu(iso: string, now: string, timeZone: string) {
  const local = utcToLocal(iso, timeZone);
  const dias = diffDays(local.slice(0, 10), utcToLocal(now, timeZone).slice(0, 10));
  const dia = dias <= 0 ? "hoje" : dias === 1 ? "ontem" : ddmm(local);
  const hora = `${Number(local.slice(11, 13))}h${local.slice(14, 16)}`;
  return { comVirgula: `${dia}, ${hora}`, comAs: `${dias > 1 ? `em ${dia}` : dia} às ${hora}` };
}

function comprados(lista: Comprada[]): string | null {
  const n = lista.length;
  if (!n) return null;
  if (lista.some((p) => isBus(p.voo.airline)))
    return n === 1 ? "1 viagem comprada." : `${n} viagens compradas.`;
  return n === 1 ? "1 voo comprado." : `${n} voos comprados.`;
}

function avisoDosNaoLidos(
  { total, recebidoEm }: EntradaDaFrase["naoLidos"],
  timeZone: string,
): FraseDoInicio["aviso"] {
  if (!total) return null;
  const dia = recebidoEm ? ddmm(utcToLocal(recebidoEm, timeZone)) : null;
  const quantos = total === 1 ? "1 e-mail" : `${total} e-mails`;
  const de = !dia ? "" : total === 1 ? ` de ${dia}` : `, o último de ${dia}`;
  return { texto: `Não consegui ler ${quantos}${de}.`, href: IMPORTAR };
}

/** O que dizer, e onde tocar, quando a leitura do e-mail está parada. */
const PARADA = {
  custo: {
    texto: "A busca completa espera você confirmar em Importar.",
    acoes: [{ tipo: "conferir", href: IMPORTAR }],
  },
  erro: {
    texto: "A leitura parou: o motivo está em Importar.",
    acoes: [{ tipo: "conferir", href: IMPORTAR }],
  },
  nenhum: { texto: "Estou tentando de novo.", acoes: [] },
} satisfies Record<string, { texto: string; acoes: AcaoDaFrase[] }>;

const citadas = (...faltas: (Falta | undefined)[]): JaDisse["trechos"] =>
  faltas.flatMap((f) => (f?.depoisDe ? [{ depoisDe: f.depoisDe, para: f.trecho.para }] : []));

/** "Não viajo" conta como resolvido: os avisos não cobram o trecho na mesma tela. */
function doNaoViajo(semanas: Semana[]): JaDisse["trechos"] {
  const pernas = semanas.flatMap((s) => [s.ida, s.volta]);
  return pernas.flatMap((p, i) => {
    const antes = pernas[i - 1];
    if ((p?.tipo !== "sem-viagem" && p?.tipo !== "sem-uso") || antes?.tipo !== "comprada")
      return [];
    // O trecho contrário do que veio antes: leva de volta à cidade de onde ele saiu.
    return [{ depoisDe: antes.voo.id, para: cidadeDe(antes.voo.origin) }];
  });
}

/** Sem semanas (quem não tem rotina), não há do que dizer "tudo certo": null. */
export function fraseDoInicio(e: EntradaDaFrase): FraseDoInicio | null {
  if (!e.semanas.length && e.volta?.tipo !== "falta") return null;
  const frase = montar(e);
  const voltou = e.volta?.tipo === "resolvida" ? [e.volta] : [];
  const trechos = [
    ...frase.jaDisse.trechos,
    ...doNaoViajo(e.semanas),
    ...voltou.map(({ depoisDe, para }) => ({ depoisDe, para })),
  ];
  return { ...frase, onibus: onibusALembrar(e, frase), jaDisse: { ...frase.jaDisse, trechos } };
}

/**
 * O primeiro problema das próximas 4 semanas, que vira a frase. O de depois não vira, mas ela
 * não diz "certo" por cima dele: `problemaLonge`, se vem antes de `ate`.
 */
function problemasDaFrase({ semanas, problemas }: EntradaDaFrase, hoje: string, ate: string) {
  const perto = semanas.slice(0, SEMANAS_A_FRENTE).at(-1)?.fim ?? hoje;
  const pelaFrente = problemas
    .filter((p) => p.dia >= hoje)
    .sort((a, b) => a.dia.localeCompare(b.dia));
  return {
    problema: pelaFrente.find((p) => p.dia <= perto),
    problemaLonge: pelaFrente.find((p) => p.dia > perto && p.dia <= ate),
  };
}

/** "4 voos comprados. Depois, falta a volta de 14 ou 15/01." */
function linhaDoCerto(
  antes: (Comprada | Falta)[],
  ate: string,
  longe: Falta | null,
  problema: { dia: string } | undefined,
): string {
  const compradas = antes.filter(
    (p): p is Comprada => p.tipo === "comprada" && diaDaPartida(p.voo) <= ate,
  );
  const depois = problema
    ? `Depois, confira o voo de ${ddmm(problema.dia)}.`
    : longe && `Depois, falta ${trechoFalta(longe)}.`;
  return [comprados(compradas), depois].filter(Boolean).join(" ");
}

/** Sem ler o e-mail, o app não sabe se a passagem já foi comprada: não manda garantir outra. */
function onibusALembrar(e: EntradaDaFrase, frase: Montada): LinhaDoOnibus[] {
  if (!e.conselhoDe || frase.tipo === "nao-sei" || frase.tipo === "desconectado") return [];
  const naFrase = new Set(frase.acoes.map((a) => ("href" in a ? a.href : null)));
  return linhasDoOnibus(e.semanas, e.conselhoDe, (t) => !!achadoDoTrecho(e.achados, t)).filter(
    (l) => !naFrase.has(l.href),
  );
}

type Montada = Omit<FraseDoInicio, "onibus">;

function montar(e: EntradaDaFrase): Montada {
  const { semanas, gmail, now, timeZone } = e;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  const fim = semanas.at(-1)?.fim ?? hoje;
  const achadoDe = (f: Falta) => {
    const { passou } = f;
    // A volta que passou pode ser comprada para qualquer dia até a da semana seguinte.
    const depois = passou
      ? (dia: string) => dia >= passou.desde && diffDays(f.trecho.dia, dia) < 7
      : undefined;
    return achadoDoTrecho(e.achados, f.trecho, depois);
  };
  const tambem = (f: Falta) => {
    const a = achadoDe(f);
    // O mesmo e-mail não serve às duas voltas.
    return a && (f === falta || a !== achado)
      ? `Achei a ${f.qual} de ${ddmm(a.dia)} no seu e-mail: confira em Importar.`
      : `Falta também ${trechoFalta(f)}.`;
  };
  const perto = (f: Falta) => diffDays(hoje, f.datas[0]) <= DIAS_DO_ALERTA;

  const todos = [...daVolta(e.volta), ...pelaFrente(semanas)];
  const corte = todos.findIndex((p) => p.tipo === "falta" && !perto(p) && !achadoDe(p));
  const antes = corte < 0 ? todos : todos.slice(0, corte);
  const longe = corte < 0 ? null : (todos[corte] as Falta);
  const semFalta = longe ? addDays(longe.datas[0], -1) : fim;
  const { problema, problemaLonge } = problemasDaFrase(e, hoje, semFalta);
  const ate = problemaLonge ? addDays(problemaLonge.dia, -1) : semFalta;
  const faltas = antes.filter((p): p is Falta => p.tipo === "falta");
  const [falta, outra] = faltas;
  const achado = falta && achadoDe(falta);

  const leu = gmail.lidoAte ? quandoLeu(gmail.lidoAte, now, timeZone) : null;
  const emDia =
    gmail.lidoAte != null &&
    Date.parse(now) - Date.parse(gmail.lidoAte) <= HORAS_DA_LEITURA * 3_600_000;
  const parado = gmail.estado === "ligado" && !emDia;
  const parada = PARADA[gmail.espera ?? "nenhum"];
  const prova =
    gmail.estado === "sem-gmail"
      ? "Pelo que está no app."
      : gmail.estado === "ligado" && emDia && leu
        ? `E-mails lidos ${leu.comAs}.`
        : null;

  const base = {
    prova,
    acoes: [] as AcaoDaFrase[],
    aviso: avisoDosNaoLidos(e.naoLidos, timeZone),
    jaDisse: { problema: null, trechos: citadas(falta, outra) } as JaDisse,
  };
  const reconectar: AcaoDaFrase = { tipo: "reconectar", href: "/app/ajustes?ver=gmail" };

  if (problema) {
    const semEmail = gmail.estado === "desconectado";
    return {
      ...base,
      tipo: "confira",
      titulo: `Confira o voo de ${ddmm(problema.dia)}.`,
      linhas: [
        problema.motivo,
        ...(falta ? [tambem(falta)] : []),
        ...(semEmail ? ["Também não estou vendo seu e-mail."] : []),
      ],
      jaDisse: { problema: problema.chave, trechos: citadas(falta) },
      acoes: [{ tipo: "conferir", href: problema.href }, ...(semEmail ? [reconectar] : [])],
    };
  }

  if (gmail.estado === "desconectado")
    return {
      ...base,
      tipo: "desconectado",
      titulo: "Não estou vendo seu e-mail.",
      linhas: ["O Gmail se desconectou. Compras e mudanças novas não chegam aqui."],
      acoes: [reconectar],
      jaDisse: { problema: null, trechos: [] },
    };

  if (achado)
    return {
      ...base,
      tipo: "achei",
      titulo: `Achei a ${falta.qual} de ${ddmm(achado.dia)} no seu e-mail.`,
      linhas: ["Confira para ela entrar no app.", ...(outra ? [tambem(outra)] : [])],
      acoes: [{ tipo: "conferir", href: IMPORTAR }, ...jaVoltei(falta)],
    };

  if (parado && !leu)
    return {
      ...base,
      tipo: "nao-sei",
      titulo: "Ainda não li seu e-mail.",
      linhas: gmail.espera ? [parada.texto] : ["Assim que ler, digo aqui se está tudo certo."],
      acoes: parada.acoes,
      jaDisse: { problema: null, trechos: [] },
    };

  if (falta && parado && leu)
    return {
      ...base,
      tipo: "nao-sei",
      titulo: `Não sei d${trechoFalta(falta)}.`,
      linhas: [
        `Não consigo ler seu e-mail desde ${leu.comVirgula}. Se você comprou depois disso, ainda não vi. ${parada.texto}`,
        ...(outra ? [tambem(outra)] : []),
      ],
      acoes: [...parada.acoes, ...jaVoltei(falta)],
    };

  if (falta) {
    const conselho = falta.passou ? null : (e.conselhoDe?.(falta.qual, falta) ?? null);
    return {
      ...base,
      tipo: "falta",
      titulo: falta.passou ? "Falta a sua volta." : `Falta ${trechoFalta(falta)}.`,
      acoes: acoesDaFalta(falta, conselho),
      ...(conselho && { conselho }),
      ...(falta.preco && {
        falta: {
          qual: falta.qual,
          dia: falta.trecho.dia,
          preco: falta.preco,
          visto: quandoFoiVisto(falta.preco.vistoEm, now, timeZone),
        },
      }),
      linhas: [
        comoFalta(falta, now, timeZone),
        ...(outra
          ? [tambem(outra)]
          : semanas.length
            ? [`O resto está certo até ${ddmm(ate)}.`]
            : []),
      ],
    };
  }

  const linha = linhaDoCerto(antes, ate, longe, problemaLonge);
  const linhas = linha ? [linha] : [];
  const jaDisse: JaDisse = {
    problema: null,
    trechos: longe && !problemaLonge ? citadas(longe) : [],
  };
  if (parado && leu)
    return {
      ...base,
      tipo: "nao-sei",
      titulo: `Até ${leu.comVirgula}, tudo certo até ${ddmm(ate)}.`,
      linhas: [...linhas, `Não consigo ler seu e-mail desde então. ${parada.texto}`],
      acoes: parada.acoes,
      jaDisse,
    };
  return { ...base, tipo: "certo", titulo: `Tudo certo até ${ddmm(ate)}.`, linhas, jaDisse };
}
