/**
 * Uma viagem próxima por dia no Google (regra aprovada pelo dono em 25/12/2026): entre as
 * dos próximos 60 dias que têm ônibus ou ainda faltam comprar, qual olhar hoje. Lógica
 * pura; os exemplos aprovados estão em viagens-proximas.test.ts.
 */
import { addDays, diffDays } from "@/lib/holidays/dates";
import { isBus } from "@/lib/trips/airlines";
import { emUso } from "@/lib/trips/sem-uso";
import { CAL_DE_DIAS, type TrechoDaPessoa } from "./calendario";
import { diaDaPartida, voosNoTrecho } from "./resolvidas";

interface Rota {
  origin: string;
  destination: string;
}
/** Uma viagem e os dias em que ela pode acontecer (domingo e segunda, por exemplo). */
export interface ViagemProxima extends Rota {
  datas: string[];
}
/** Uma busca pedida: a data do voo, o dia da busca e o menor preço que serviu à pessoa. */
export interface Vista extends Rota {
  date: string;
  dia: string;
  cents: number | null;
  /** O Google não respondeu, ou a busca nem saiu. */
  falhou?: boolean;
}

/** Até este preço a viagem volta a ser olhada logo; acima, só quando a vez está livre. */
const VALE_ACOMPANHAR = 40_000;
const DIAS_ATE_VOLTAR = 4;
/** Avião comprado a até tantos dias do ônibus é a mesma viagem. */
const MESMA_VIAGEM_DIAS = 3;
/** Buscas por viagem. Feriado colado pode dar 3 dias possíveis: eles se revezam. */
const DATAS_POR_VIAGEM = 2;

const chave = (r: Rota, date: string) => `${r.origin.trim()}|${r.destination.trim()}|${date}`;

/** O dia do ônibus e o seguinte (o noturno chega de manhã), se não há avião para a viagem. */
export function viagensDeOnibus(trechos: TrechoDaPessoa[]): ViagemProxima[] {
  return trechos
    .filter((t) => isBus(t.airline) && t.status === "active" && emUso(t))
    .flatMap((t) => {
      const rota = { origin: t.origin.trim(), destination: t.destination.trim() };
      const dia = diaDaPartida({ ...t, ...rota });
      const deAviao = voosNoTrecho(trechos, rota).some(
        (v) => Math.abs(diffDays(v.dia, dia)) <= MESMA_VIAGEM_DIAS,
      );
      return deAviao ? [] : [{ ...rota, datas: [dia, addDays(dia, 1)] }];
    });
}

const comDatas = (viagens: ViagemProxima[], serve: (v: ViagemProxima, d: string) => boolean) =>
  viagens
    .map((v) => ({ ...v, datas: v.datas.filter((d) => serve(v, d)) }))
    .filter((v) => v.datas.length);

/**
 * De amanhã até a véspera do dia em que o calendário do Google começa. A viagem só entra
 * inteira: vista pela metade, contaria como vista por 4 dias.
 */
export const naFaixaProxima = (viagens: ViagemProxima[], hoje: string): ViagemProxima[] =>
  comDatas(
    viagens.filter((v) => v.datas.every((d) => d < addDays(hoje, CAL_DE_DIAS))),
    (_, d) => d > hoje,
  );

/** Só as datas que algum monitor da rota olha (`rota|data`), sem viagem repetida. */
export function comAlvo(viagens: ViagemProxima[], alvos: ReadonlySet<string>): ViagemProxima[] {
  const usadas = new Set<string>();
  return comDatas(viagens, (v, d) => {
    const k = chave(v, d);
    if (!alvos.has(k) || usadas.has(k)) return false;
    usadas.add(k);
    return true;
  });
}

export const chaveDaData = chave;

const maisRecente = (vistas: Vista[]) => vistas.reduce((m, x) => (x.dia > m ? x.dia : m), "");

/** A última vez em que a viagem foi olhada e o menor preço daquele dia. */
function ultimaVez(v: ViagemProxima, vistas: Vista[]) {
  const pedidas = vistas.filter((x) => v.datas.some((d) => chave(v, d) === chave(x, x.date)));
  const daViagem = pedidas.filter((x) => !x.falhou);
  const dia = maisRecente(daViagem);
  const precos = daViagem.flatMap((x) => (x.dia === dia && x.cents !== null ? [x.cents] : []));
  return {
    dia,
    cents: precos.length ? Math.min(...precos) : null,
    falhouEm: maisRecente(pedidas.filter((x) => x.falhou)),
  };
}

/** As datas da viagem que cabem hoje: as que esperam há mais tempo e, no empate, a primeira. */
function datasDeHoje(v: ViagemProxima, vistas: Vista[]): ViagemProxima {
  if (v.datas.length <= DATAS_POR_VIAGEM) return v;
  const olhada = (d: string) =>
    maisRecente(vistas.filter((x) => !x.falhou && chave(v, d) === chave(x, x.date)));
  const datas = [...v.datas]
    .sort((a, b) => olhada(a).localeCompare(olhada(b)) || a.localeCompare(b))
    .slice(0, DATAS_POR_VIAGEM)
    .sort();
  return { ...v, datas };
}

/**
 * A viagem de hoje: a que nunca foi olhada; depois a de até R$ 400 olhada há 4 dias ou
 * mais; na vez que sobra, uma das caras (ou sem voo). Em cada grupo, a que espera há mais
 * tempo e, no empate, a mais próxima. A que falhou ontem passa a vez por um dia, para uma
 * busca que sempre falha não prender a fila.
 */
export function escolherViagem(
  viagens: ViagemProxima[],
  vistas: Vista[],
  hoje: string,
): ViagemProxima | null {
  const candidatas = viagens.flatMap((viagem) => {
    const { dia, cents, falhouEm } = ultimaVez(viagem, vistas);
    if (falhouEm > dia && diffDays(falhouEm, hoje) <= 1)
      return [{ viagem, dia: falhouEm, grupo: 2 }];
    if (!dia) return [{ viagem, dia, grupo: 0 }];
    if (cents === null || cents > VALE_ACOMPANHAR) return [{ viagem, dia, grupo: 2 }];
    return diffDays(dia, hoje) >= DIAS_ATE_VOLTAR ? [{ viagem, dia, grupo: 1 }] : [];
  });
  candidatas.sort(
    (a, b) =>
      a.grupo - b.grupo ||
      a.dia.localeCompare(b.dia) ||
      a.viagem.datas[0].localeCompare(b.viagem.datas[0]) ||
      a.viagem.origin.localeCompare(b.viagem.origin),
  );
  return candidatas.length ? datasDeHoje(candidatas[0].viagem, vistas) : null;
}

// A linha da busca fica em price_calendar_pilot, como a das datas distantes. A coluna
// `fields` diz que é de viagem próxima e guarda o menor preço achado, que decide a volta.
const MARCA = "viagem proxima";

export const marcaPerto = (cents: number | null): string =>
  cents === null ? MARCA : `${MARCA}; menor_centavos=${cents}`;

export function lerMarcaPerto(fields: string | null): { perto: boolean; cents: number | null } {
  if (!fields?.startsWith(MARCA)) return { perto: false, cents: null };
  const m = /^viagem proxima; menor_centavos=([1-9]\d{0,8})$/.exec(fields);
  return { perto: true, cents: m ? Number(m[1]) : null };
}
