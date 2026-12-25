/**
 * Uma viagem próxima por dia no Google (regra aprovada pelo dono em 25/12/2026): entre as
 * dos próximos 60 dias que têm ônibus ou ainda faltam comprar, qual olhar hoje. Lógica
 * pura; os exemplos aprovados estão em viagens-proximas.test.ts.
 */
import { addDays, diffDays } from "@/lib/holidays/dates";
import { isBus } from "@/lib/trips/airlines";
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
/** Uma busca já feita: a data do voo, o dia da busca e o menor preço que serviu à pessoa. */
export interface Vista extends Rota {
  date: string;
  dia: string;
  cents: number | null;
}

/** Até este preço a viagem volta a ser olhada logo; acima, só quando a vez está livre. */
const VALE_ACOMPANHAR = 40_000;
const DIAS_ATE_VOLTAR = 4;
/** Avião comprado a até tantos dias do ônibus é a mesma viagem. */
const MESMA_VIAGEM_DIAS = 3;

const chave = (r: Rota, date: string) => `${r.origin.trim()}|${r.destination.trim()}|${date}`;

/** O dia do ônibus e o seguinte (o noturno chega de manhã), se não há avião para a viagem. */
export function viagensDeOnibus(trechos: TrechoDaPessoa[]): ViagemProxima[] {
  return trechos
    .filter((t) => isBus(t.airline) && t.status === "active")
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

/** De amanhã até a véspera do dia em que o calendário do Google começa. */
export const naFaixaProxima = (viagens: ViagemProxima[], hoje: string): ViagemProxima[] =>
  comDatas(viagens, (_, d) => d > hoje && d < addDays(hoje, CAL_DE_DIAS));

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

/** A última vez em que a viagem foi olhada e o menor preço daquele dia. */
function ultimaVez(v: ViagemProxima, vistas: Vista[]) {
  const daViagem = vistas.filter((x) => v.datas.some((d) => chave(v, d) === chave(x, x.date)));
  const dia = daViagem.reduce((m, x) => (x.dia > m ? x.dia : m), "");
  const precos = daViagem.flatMap((x) => (x.dia === dia && x.cents !== null ? [x.cents] : []));
  return { dia, cents: precos.length ? Math.min(...precos) : null };
}

/**
 * A viagem de hoje: a que nunca foi olhada; depois a de até R$ 400 olhada há 4 dias ou
 * mais; na vez que sobra, uma das caras (ou sem voo). Em cada grupo, a que espera há mais
 * tempo e, no empate, a mais próxima.
 */
export function escolherViagem(
  viagens: ViagemProxima[],
  vistas: Vista[],
  hoje: string,
): ViagemProxima | null {
  const candidatas = viagens.flatMap((viagem) => {
    const { dia, cents } = ultimaVez(viagem, vistas);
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
  return candidatas[0]?.viagem ?? null;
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
