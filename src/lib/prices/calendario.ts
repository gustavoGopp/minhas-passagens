import { airportTimeZone } from "@/lib/airports";
import { addDays, diffDays } from "@/lib/holidays/dates";
import { isBus } from "@/lib/trips/airlines";
import type { SemUso } from "@/lib/trips/sem-uso";
import { utcToLocal } from "@/lib/trips/time";

// Busca do Google de 2 a 5 meses à frente (regra aprovada pelo dono em 04/12): contas
// puras, sem banco nem rede. A tabela de exemplos está em calendario.test.ts.

/** O calendário olha de hoje+60 a hoje+150 dias. */
export const CAL_DE_DIAS = 60;
export const CAL_ATE_DIAS = 150;
/** Teto de buscas por data por pessoa por dia, somando todos os monitores. */
export const DATAS_POR_DIA = 4;
/** No dia em que o Google olha uma viagem próxima (regra de 25/12), sobram 3. */
export const DATAS_COM_VIAGEM_PROXIMA = 3;
/** Onde ficam as buscas do Google, e o motivo da data escolhida que ainda não foi buscada. */
export const TABELA_DO_GOOGLE = "price_calendar_pilot";
export const A_ESPERA = "à espera";
/** Data buscada há até este número de dias só volta se o calendário caiu bastante. */
const DIAS_DE_DESCANSO = 3;
/** Queda do preço do calendário que faz a data voltar antes do descanso: 10%. */
const QUEDA_QUE_REPETE_PCT = 10;

export interface Intervalo {
  inicio: string;
  fim: string;
}

/** O intervalo pedido ao calendário: uma busca cobre os 91 dias. */
export function intervaloDoCalendario(today: string): Intervalo {
  return { inicio: addDays(today, CAL_DE_DIAS), fim: addDays(today, CAL_ATE_DIAS) };
}

/**
 * A faixa das datas que podem ganhar busca por data. Começa um dia depois do calendário:
 * na tabela do piloto, a linha da busca por data do dia hoje+60 teria a mesma chave da
 * linha do calendário (monitor, dia da rodada, início do intervalo).
 */
export function faixaDasDatas(today: string): Intervalo {
  return { inicio: addDays(today, CAL_DE_DIAS + 1), fim: addDays(today, CAL_ATE_DIAS) };
}

/** Uma data que pode ganhar busca por data, com o preço do calendário (null no rodízio). */
export interface Candidata {
  monitorId: string;
  /** Monitores do mesmo grupo dividem a busca da data; sem grupo, cada um tem a sua. */
  grupo?: string;
  date: string;
  calCents: number | null;
}

/** Uma busca por data já feita: quando foi e o preço do calendário naquele dia. */
export interface BuscaAnterior {
  monitorId: string;
  grupo?: string;
  date: string;
  roundDate: string;
  calCents: number | null;
}

/** Trecho de uma passagem da pessoa (voo ou ônibus), com a situação da passagem. */
export interface TrechoDaPessoa {
  airline: string;
  origin: string;
  destination: string;
  departs_at: string;
  arrives_at?: string | null;
  status: string;
  /** "Comprei, mas não vou usar" (src/lib/trips/sem-uso.ts). */
  sem_uso?: SemUso | null;
}

/**
 * A passagem tira o trecho dos avisos de preço? O voo, sim, a não ser que a pessoa vá de
 * outro jeito; o ônibus, só quando ela não vai viajar.
 */
export const resolveOTrecho = (t: TrechoDaPessoa) =>
  t.status === "active" && (t.sem_uso ? t.sem_uso === "nao_viajo" : !isBus(t.airline));

/** Dias (locais do aeroporto de origem) em que a pessoa já tem voo ativo neste trecho. */
export function datasComVoo(
  trechos: TrechoDaPessoa[],
  rota: { origin: string; destination: string },
): Set<string> {
  const datas = new Set<string>();
  for (const t of trechos) {
    if (!resolveOTrecho(t)) continue;
    if (t.origin.trim() !== rota.origin.trim()) continue;
    if (t.destination.trim() !== rota.destination.trim()) continue;
    const tz = airportTimeZone(t.origin.trim()) ?? "America/Sao_Paulo";
    datas.add(utcToLocal(t.departs_at, tz).slice(0, 10));
  }
  return datas;
}

/**
 * Monitores da mesma rota e com o mesmo filtro de conexão fazem a mesma pergunta ao
 * Google: uma busca por data serve a todos (tabela 2, issue 129).
 */
export function grupoDaBusca(m: { allow_connections: boolean }): string {
  return m.allow_connections ? "com conexão" : "só direto";
}

const chaveDaBusca = (b: { monitorId: string; grupo?: string; date: string }) =>
  `${b.grupo ?? b.monitorId}|${b.date}`;

/** Uma busca por data em cada grupo: fica a primeira da lista. */
function semRepetir<T extends { monitorId: string; grupo?: string; date: string }>(lista: T[]) {
  const vistas = new Set<string>();
  return lista.filter((b) => {
    const chave = chaveDaBusca(b);
    if (vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
}

/** Datas-alvo do monitor dentro da faixa, com preço no calendário e sem voo já comprado. */
export function candidatas(input: {
  monitorId: string;
  grupo?: string;
  alvos: string[];
  faixa: Intervalo;
  precos: ReadonlyMap<string, number>;
  comVoo: ReadonlySet<string>;
}): Candidata[] {
  return input.alvos
    .filter((d) => d >= input.faixa.inicio && d <= input.faixa.fim && !input.comVoo.has(d))
    .flatMap((date) => {
      const calCents = input.precos.get(date);
      if (calCents === undefined) return [];
      const { monitorId, grupo } = input;
      return [{ monitorId, ...(grupo ? { grupo } : {}), date, calCents }];
    });
}

/** A busca mais recente de cada data de cada grupo de monitores. */
function ultimaBusca(anteriores: BuscaAnterior[]): Map<string, BuscaAnterior> {
  const ultima = new Map<string, BuscaAnterior>();
  for (const a of anteriores) {
    const chave = chaveDaBusca(a);
    const atual = ultima.get(chave);
    if (!atual || a.roundDate > atual.roundDate) ultima.set(chave, a);
  }
  return ultima;
}

/**
 * As `vagas` candidatas mais baratas no calendário. No empate, primeiro a data nunca
 * buscada, depois a buscada há mais tempo e, por fim, a mais próxima (28/12/2026: com o
 * calendário todo no mesmo preço, as datas distantes nunca eram olhadas). Data
 * que ganhou busca nos últimos 3 dias só entra se o calendário caiu 10% ou mais desde
 * então; sem saber o preço daquela busca, não entra.
 */
export function escolherDatas(
  cands: Candidata[],
  anteriores: BuscaAnterior[],
  today: string,
  vagas: number,
): Candidata[] {
  const ultima = ultimaBusca(anteriores);
  const quando = (c: Candidata) => ultima.get(chaveDaBusca(c))?.roundDate ?? "";
  return semRepetir(cands)
    .filter((c) => {
      if (c.calCents === null) return false;
      const antes = ultima.get(chaveDaBusca(c));
      if (!antes || diffDays(antes.roundDate, today) > DIAS_DE_DESCANSO) return true;
      if (antes.calCents === null) return false;
      return c.calCents * 100 <= antes.calCents * (100 - QUEDA_QUE_REPETE_PCT);
    })
    .sort(
      (a, b) =>
        (a.calCents ?? 0) - (b.calCents ?? 0) ||
        quando(a).localeCompare(quando(b)) ||
        a.date.localeCompare(b.date),
    )
    .slice(0, Math.max(0, vagas));
}

/**
 * Rota sem calendário: as datas-alvo se revezam. Primeiro as nunca buscadas, depois as
 * buscadas há mais tempo (empate: a data mais próxima). Data já buscada hoje não entra.
 */
export function rodizio(
  alvos: { monitorId: string; grupo?: string; date: string }[],
  anteriores: BuscaAnterior[],
  today: string,
  vagas: number,
): Candidata[] {
  const ultima = ultimaBusca(anteriores);
  return semRepetir(alvos)
    .map((a) => ({ ...a, quando: ultima.get(chaveDaBusca(a))?.roundDate ?? "" }))
    .filter((a) => a.quando < today)
    .sort((a, b) => a.quando.localeCompare(b.quando) || a.date.localeCompare(b.date))
    .slice(0, Math.max(0, vagas))
    .map((a) => ({ monitorId: a.monitorId, date: a.date, calCents: null }));
}

/**
 * Quantas buscas por data esta rota pode escolher hoje: o que falta do teto da pessoa,
 * dividido pelas rotas que ainda não fizeram a rodada do dia (contando esta). Sem a
 * divisão, a rota checada primeiro ficaria sempre com as 4. Com um teto ímpar, a vaga a
 * mais troca de rota a cada `dia`.
 */
export function vagasDaRota(
  escolhidasHoje: number,
  rotasSemRodada: number,
  { teto, dia }: { teto: number; dia: string | null } = { teto: DATAS_POR_DIA, dia: null },
): number {
  const restam = Math.max(0, teto - escolhidasHoje);
  const parte = restam / Math.max(1, rotasSemRodada);
  const paraBaixo = dia !== null && diffDays("2027-01-01", dia) % 2 !== 0;
  return paraBaixo ? Math.max(Math.min(1, restam), Math.floor(parte)) : Math.ceil(parte);
}

// Cada busca por data vira uma linha em price_calendar_pilot (intervalo de um dia só).
// A coluna `fields` diz que a linha é de busca por data e guarda o preço do calendário
// naquele dia, que é o que a regra dos 10% compara depois.
const MARCA = "busca por data";

export function marcaDaBusca(calCents: number | null): string {
  return calCents === null ? `${MARCA}; rodizio` : `${MARCA}; calendario_centavos=${calCents}`;
}

export function lerMarca(fields: string | null): { porData: boolean; calCents: number | null } {
  if (!fields?.startsWith(MARCA)) return { porData: false, calCents: null };
  const m = /^busca por data; calendario_centavos=([1-9]\d{0,8})$/.exec(fields);
  return { porData: true, calCents: m ? Number(m[1]) : null };
}
