/**
 * O feriado na rotina (tabela da sexta entrega): a semana quase toda de folga não pede
 * viagem, e o feriado colado no trecho dá mais dias para viajar. Conta o feriado da cidade
 * onde a pessoa trabalha, não o da cidade de casa. Lógica pura.
 */
import { folgaEm, type HolidayEvent, type Lugar } from "@/lib/holidays";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { lugarDe } from "@/lib/holidays/lugares";
import {
  datasDaPerna,
  diaDaPartida,
  primeiroDiaDaPerna,
  type Trajeto,
} from "@/lib/prices/resolvidas";
import type { Rotina, Sentido } from "./semanas";

/**
 * Onde a pessoa trabalha, pela rotina: a cidade em que passa os dias úteis entre os dois
 * sentidos. Quem vai a São Paulo no domingo ou na segunda e sai na quinta ou na sexta trabalha lá, more
 * onde morar. `chegada` leva até lá; `saida` traz de lá.
 */
export interface Trabalho {
  lugar: Lugar;
  chegada: "ida" | "volta";
  daChegada: Sentido;
  daSaida: Sentido;
  /** Dias entre o último dia da chegada e o primeiro da saída. */
  duracao: number;
}

const primeiroDia = (s: Sentido) => primeiroDiaDaPerna(s.dias) ?? 0;
/** Dias seguidos de um sentido (domingo a terça) ainda são uma viagem só. */
const UMA_VIAGEM = 2;
/** Dias entre o primeiro e o último dia do sentido na semana. */
function extensao(s: Sentido): number {
  const datas = datasDaPerna(s.dias, "2027-01-03");
  return diffDays(datas[0], datas[datas.length - 1]);
}
const util = (d: string) => weekday(d) >= 1 && weekday(d) <= 5;

export function trabalhoDaRotina({ ida, volta }: Rotina): Trabalho | null {
  if (!ida || !volta) return null;
  const duracao = (a: Sentido, b: Sentido) =>
    (primeiroDia(b) - primeiroDia(a) - extensao(a) + 14) % 7;
  /** Os dias da semana inteiros entre chegar por `a` e sair por `b`. */
  const entre = (a: Sentido, b: Sentido) => {
    const chegou = primeiroDia(a) + extensao(a);
    return Array.from({ length: Math.max(0, duracao(a, b) - 1) }, (_, i) => (chegou + i + 1) % 7);
  };
  const uteis = (dias: number[]) => dias.filter((d) => d >= 1 && d <= 5).length;
  /** Do outro lado, só o fim de semana (com o sábado inteiro). */
  const soFimDeSemana = (dias: number[]) => dias.includes(6) && uteis(dias) === 0;
  // Só com certeza: uma viagem por semana, e do outro lado só o fim de semana. Quem vai na
  // terça e volta na quinta pode trabalhar nas duas cidades: nada muda para essa rotina.
  if (extensao(ida) > UMA_VIAGEM || extensao(volta) > UMA_VIAGEM) return null;
  const [naIda, naVolta] = [entre(ida, volta), entre(volta, ida)];
  const trabalhaNaIda = uteis(naIda) > 0 && soFimDeSemana(naVolta);
  const trabalhaNaVolta = uteis(naVolta) > 0 && soFimDeSemana(naIda);
  if (!trabalhaNaIda && !trabalhaNaVolta) return null;
  const [chegada, daChegada, daSaida] = trabalhaNaIda
    ? (["ida", ida, volta] as const)
    : (["volta", volta, ida] as const);
  const lugar = lugarDe(daChegada.destination);
  return lugar && { lugar, chegada, daChegada, daSaida, duracao: duracao(daChegada, daSaida) };
}

/** Uma estada no trabalho: o último dia para chegar e o primeiro para sair. */
interface Estada {
  chega: string;
  sai: string;
}

function estadaDe(t: Trabalho, qual: "ida" | "volta", datas: string[]): Estada {
  if (qual === t.chegada) {
    const chega = datas[datas.length - 1];
    return { chega, sai: addDays(chega, t.duracao) };
  }
  return { chega: addDays(datas[0], -t.duracao), sai: datas[0] };
}

/** Os voos de cada sentido, pela semana. */
type VoosDaRotina = Record<"ida" | "volta", Map<string, Trajeto[]>>;

/** Os voos já comprados para chegar e para sair nesta estada. */
function comprados(
  t: Trabalho,
  e: Estada,
  voos: VoosDaRotina,
): { chegada?: Trajeto; saida?: Trajeto } {
  const saida = t.chegada === "ida" ? "volta" : "ida";
  return {
    chegada: voos[t.chegada].get(addDays(e.chega, -extensao(t.daChegada)))?.[0],
    saida: voos[saida].get(e.sai)?.at(-1),
  };
}

/** O primeiro dia útil do calendário a partir da chegada (domingo → segunda). */
function primeiroUtil(e: Estada): string {
  let d = e.chega;
  while (!util(d)) d = addDays(d, 1);
  return d;
}

/** Com 2 dias de trabalho ou menos, de segunda a sexta, a semana não pede viagem. */
const DIAS_QUE_DISPENSAM = 2;
function semDiasDeTrabalho(e: Estada, folga: (d: string) => boolean): boolean {
  const util1 = primeiroUtil(e);
  const segunda = addDays(util1, 1 - weekday(util1));
  const dias = [0, 1, 2, 3, 4].map((i) => addDays(segunda, i));
  return dias.filter((d) => !folga(d)).length <= DIAS_QUE_DISPENSAM;
}

/** Os dias de um trecho e, nos que o feriado mudou, até que hora dá para ir. */
export interface Dias {
  datas: string[];
  ate: Map<string, string>;
}
const FIM_DO_DIA = "23:59";

/**
 * O feriado colado no trecho dá mais dias para viajar: com a segunda de feriado, a ida pode
 * ser até terça cedo; com a quinta de feriado, a volta pode ser desde quarta.
 */
function diasComFeriado(
  t: Trabalho,
  e: Estada,
  qual: "ida" | "volta",
  datas: string[],
  folga: (d: string) => boolean,
): Dias {
  const ate = new Map<string, string>();
  if (qual === t.chegada) {
    let d = primeiroUtil(e);
    if (!folga(d)) return { datas, ate };
    while (folga(d) || !util(d)) d = addDays(d, 1);
    if (d > e.sai) return { datas, ate };
    for (let x = e.chega; x < d; x = addDays(x, 1)) ate.set(x, FIM_DO_DIA);
    const doUltimoDia = t.daChegada.slots.filter((s) => s.weekday === weekday(e.chega));
    ate.set(
      d,
      doUltimoDia
        .map((s) => s.to)
        .sort()
        .at(-1) ?? FIM_DO_DIA,
    );
  } else {
    let d = e.sai;
    while (!util(d)) d = addDays(d, -1);
    if (!folga(d)) return { datas, ate };
    while (folga(d) || !util(d)) d = addDays(d, -1);
    if (d < e.chega) return { datas, ate };
    for (let x = d; x < e.sai; x = addDays(x, 1)) ate.set(x, FIM_DO_DIA);
  }
  return { datas: [...new Set([...datas, ...ate.keys()])].sort(), ate };
}

/**
 * Os dias em que dá para fazer um trecho ainda não comprado, contando os feriados; null
 * quando a semana é de feriado e nenhum dos dois trechos foi comprado.
 */
export function diasDoTrecho(input: {
  trabalho: Trabalho | null;
  qual: "ida" | "volta";
  datas: string[];
  voos: VoosDaRotina;
  holidays: HolidayEvent[];
}): Dias | null {
  const { trabalho, qual, datas, voos, holidays } = input;
  if (!trabalho) return { datas, ate: new Map() };
  const folga = (d: string) =>
    holidays.some((h) => h.date <= d && h.endDate >= d && folgaEm(h, trabalho.lugar));
  const estada = estadaDe(trabalho, qual, datas);
  const { chegada, saida } = comprados(trabalho, estada, voos);
  if (semDiasDeTrabalho(estada, folga) && !chegada && !saida) return null;
  const dias = diasComFeriado(trabalho, estada, qual, datas, folga);
  // Dia a mais só entre os voos comprados: não dá para chegar depois de sair.
  const cabe = (d: string) =>
    datas.includes(d) ||
    ((!chegada || d >= diaDaPartida(chegada)) && (!saida || d <= diaDaPartida(saida)));
  return { ...dias, datas: dias.datas.filter(cabe) };
}
