/**
 * O preço da rotina vem só do Google (dono, 28/12/2026). Toda manhã, para cada sentido, uma
 * busca de calendário por horário da rotina traz o preço de todas as datas dos próximos 5
 * meses; as que cabem no teto ganham uma busca por data, que diz qual é o voo. Contas puras;
 * o banco e a rede estão em `rotina-no-google-motor.ts`.
 */
import { z } from "zod";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import type { Rotina } from "@/lib/semanas/semanas";
import { normalizeAirline } from "./filter";
import { inWindows } from "./rule";
import type { MonitorConfig, Offer, Target, TimeWindow } from "./types";

/** Até onde o calendário vai: os 5 meses da rotina. */
export const ROTINA_ATE_DIAS = 150;
/** Mais horários diferentes do que isto num sentido não cabem na cota do mês. */
export const MAX_HORARIOS = 3;
/** Buscas por data num dia, somando os dois sentidos. */
export const MAX_VOOS_POR_DIA = 4;
/** Calendários que a rotina de sempre gasta por dia: dois horários na ida e dois na volta. */
const CALENDARIOS_POR_DIA = 4;
/** O que fica guardado, por dia que falta no mês, para a tela Comprar e as outras buscas. */
const RESERVA_POR_DIA = 1;

/** Viagem até aqui passa na frente na busca do voo, se ele não foi aberto há pouco. */
const PERTO_DIAS = 28;
const REABRIR_DIAS = 7;

type Filtros = Pick<MonitorConfig, "airlines" | "allow_connections">;

/**
 * O horário no formato do Google (`outbound_times`): horas cheias, "18,23" = das 18:00 às
 * 23:59. Horário quebrado encolhe para a hora de dentro: nunca entra voo fora do da pessoa.
 * null quando não sobra hora nenhuma.
 */
export function horasDoGoogle({ from, to }: TimeWindow): string | null {
  const [h, m] = from.split(":").map(Number);
  const [ah, am] = to.split(":").map(Number);
  const inicio = m > 0 ? h + 1 : h;
  const fim = am === 59 ? ah : ah - 1;
  return inicio <= fim ? `${inicio},${fim}` : null;
}

export const companhiasDe = (m: Pick<MonitorConfig, "airlines">) =>
  [...new Set(m.airlines.map(normalizeAirline))].sort();

/** Com que filtros o preço foi pedido. Se a rotina mudar, o preço antigo deixa de valer. */
export const filtroDaBusca = (horas: string, m: Filtros) =>
  [horas, companhiasDe(m).join(","), m.allow_connections ? "conexao" : "direto"].join("|");

/** `google_do_dia.no_horario`: o preço da data, quando e com que filtros foi pedido. */
export const noHorarioSchema = z.object({
  centavos: z.number().int().positive(),
  em: z.string(),
  filtro: z.string(),
});

/** Uma busca de calendário e as datas da rotina que ela responde. */
export interface PedidoDaRotina {
  horas: string;
  datas: Set<string>;
}

/**
 * As buscas de calendário de um sentido, uma por horário. Os dias que um feriado abre
 * (`aMais`) só entram se o horário deles já é pedido: os outros ficam para a busca por data.
 */
export function pedidosDaRotina(daRegra: Target[], aMais: Target[]): PedidoDaRotina[] {
  const pedidos = new Map<string, Set<string>>();
  for (const { date, windows } of daRegra)
    for (const w of windows) {
      const horas = horasDoGoogle(w);
      if (!horas) continue;
      if (!pedidos.has(horas) && pedidos.size === MAX_HORARIOS) continue;
      pedidos.set(horas, (pedidos.get(horas) ?? new Set()).add(date));
    }
  for (const { date, windows } of aMais)
    for (const w of windows) pedidos.get(horasDoGoogle(w) ?? "")?.add(date);
  return [...pedidos].map(([horas, datas]) => ({ horas, datas }));
}

/** Quantos dias o mês ainda tem depois de hoje. */
const diasDepois = (hoje: string) => {
  const [ano, mes] = hoje.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
  return diffDays(hoje, ultimo);
};

/**
 * Quantas buscas por data cabem hoje, nos dois sentidos: o que sobra do mês depois de
 * guardar os calendários dos dias que faltam, repartido entre eles.
 */
export function voosQueCabem(cabem: number, hoje: string): number {
  const depois = diasDepois(hoje);
  const livres = cabem - depois * CALENDARIOS_POR_DIA - (depois + 1) * RESERVA_POR_DIA;
  return Math.min(MAX_VOOS_POR_DIA, Math.max(0, Math.floor(livres / (depois + 1))));
}

/** O que as outras rotas não podem gastar: os calendários da rotina até o fim do mês. */
export const reservaDaRotina = (hoje: string) => (diasDepois(hoje) + 1) * CALENDARIOS_POR_DIA;

export interface DataDaRotina {
  date: string;
  /** O preço do calendário de hoje; null no dia de feriado que ele não respondeu. */
  cents: number | null;
}

/**
 * As datas que ganham a busca do voo: as que cabem no teto. Primeiro as das próximas semanas
 * sem voo aberto há 7 dias; depois a nunca buscada e a buscada há mais tempo, a mais barata
 * e a mais próxima. No fim, as sem preço.
 */
export function datasParaVerOVoo(
  datas: DataDaRotina[],
  /** Dia da última busca por data de cada uma. */
  buscadaEm: Map<string, string>,
  tetoCents: number,
  vagas: number,
  hoje: string,
): DataDaRotina[] {
  const quando = (d: DataDaRotina) => buscadaEm.get(d.date) ?? "";
  const urgente = (d: DataDaRotina) =>
    diffDays(hoje, d.date) <= PERTO_DIAS && quando(d) <= addDays(hoje, -REABRIR_DIAS);
  return datas
    .filter((d) => d.cents === null || d.cents <= tetoCents)
    .sort(
      (a, b) =>
        Number(a.cents === null) - Number(b.cents === null) ||
        Number(urgente(b)) - Number(urgente(a)) ||
        quando(a).localeCompare(quando(b)) ||
        (a.cents ?? 0) - (b.cents ?? 0) ||
        a.date.localeCompare(b.date),
    )
    .slice(0, Math.max(0, vagas));
}

/** Os filtros com que o preço destes horários pode ter sido pedido. */
export const filtrosDosHorarios = (slots: TimeWindow[], m: Filtros): Set<string> =>
  new Set(
    slots.flatMap((s) => {
      const horas = horasDoGoogle(s);
      return horas ? [filtroDaBusca(horas, m)] : [];
    }),
  );

export const fimDaRotina = (hoje: string) => addDays(hoje, ROTINA_ATE_DIAS);

/**
 * A rotina já cuida deste voo, no dia, no horário e no teto dela? Então o preço da fonte
 * grátis não vira aviso: quem avisa é o Google. Acima do teto dela, a outra busca (um
 * feriadão com teto maior, por exemplo) segue avisando.
 */
export function cuidadoPelaRotina(
  rotina: Rotina | null | undefined,
  rota: { origin: string; destination: string },
  hoje: string,
  /** Até quanto cada monitor da rotina aceita. */
  tetos: Map<string, number>,
): (o: Pick<Offer, "date" | "time" | "priceCents">) => boolean {
  const monitores = [rotina?.ida, rotina?.volta]
    .flatMap((s) => s?.monitores ?? [])
    .filter((m) => m.origin === rota.origin && m.destination === rota.destination);
  return ({ date, time, priceCents }) =>
    date <= fimDaRotina(hoje) &&
    monitores.some(
      (m) =>
        priceCents <= (tetos.get(m.id) ?? 0) &&
        inWindows(
          time,
          m.slots.filter((x) => x.weekday === weekday(date)),
        ),
    );
}
