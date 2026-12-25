/**
 * Datas de um monitor que a pessoa já resolveu comprando a passagem: saem dos avisos de
 * preço e das buscas no Google (tabela 2 da segunda entrega). Quem comprou a ida de
 * segunda não precisa do preço de domingo da mesma semana. Lógica pura.
 */
import { airportTimeZone, findAirport } from "@/lib/airports";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import type { HolidayEvent } from "@/lib/holidays/types";
import { isBus } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";
import { resolveOTrecho, type TrechoDaPessoa } from "./calendario";
import { diasDoFeriadao, longWeekends } from "./rule";
import type { MonitorRule } from "./types";

/** Guarulhos leva a São Paulo: para saber se o trecho está comprado, é a mesma cidade. */
export const cidadeDoTrecho = (cidade: string) => (cidade === "Guarulhos" ? "São Paulo" : cidade);

/** Cidade a que o aeroporto leva; fora da lista, o próprio código. */
export const cidadeDe = (iata: string) =>
  cidadeDoTrecho(findAirport(iata)?.city ?? iata.trim().toUpperCase());

/** As duas rotas ligam as mesmas cidades, no mesmo sentido (GIG → GRU e SDU → CGH). */
export const mesmasCidades = (
  a: { origin: string; destination: string },
  b: { origin: string; destination: string },
) =>
  cidadeDe(a.origin) === cidadeDe(b.origin) && cidadeDe(a.destination) === cidadeDe(b.destination);

/** Dia da partida, no horário local do aeroporto. */
export const diaDaPartida = (t: { origin: string; departs_at: string }) =>
  utcToLocal(t.departs_at, airportTimeZone(t.origin) ?? "America/Sao_Paulo").slice(0, 10);

export type Trajeto = Pick<TrechoDaPessoa, "origin" | "destination" | "departs_at" | "arrives_at">;
const HORA_MS = 3_600_000;
const CONEXAO_MS = 6 * HORA_MS;
const BATE_VOLTA_MS = 48 * HORA_MS;

/**
 * O trecho é só conexão no caminho de outra viagem? GIG → GRU que segue para Salvador em
 * até 6 horas não leva a São Paulo. Voltar para onde saiu, ou seguir só depois, não é conexão.
 */
export function emConexao(t: Trajeto, todos: Trajeto[]): boolean {
  const liga = (a: Trajeto, b: Trajeto) => {
    const espera = Date.parse(b.departs_at) - Date.parse(a.arrives_at ?? a.departs_at);
    return (
      cidadeDe(a.destination) === cidadeDe(b.origin) &&
      cidadeDe(a.origin) !== cidadeDe(b.destination) &&
      Date.parse(b.departs_at) > Date.parse(a.departs_at) &&
      espera >= 0 &&
      espera <= CONEXAO_MS
    );
  };
  return todos.some((o) => liga(t, o) || liga(o, t));
}

/** O trecho vem até 48 horas depois do trecho contrário (bate-volta de segunda)? */
export function logoAposAIda(t: Trajeto, todos: Trajeto[]): boolean {
  const contrario = { origin: t.destination, destination: t.origin };
  return todos.some((o) => {
    const antes = Date.parse(t.departs_at) - Date.parse(o.departs_at);
    return mesmasCidades(o, contrario) && antes > 0 && antes <= BATE_VOLTA_MS;
  });
}

/** Um voo da pessoa no trecho: o dia local e se veio logo depois do trecho contrário. */
export interface VooNoTrecho {
  dia: string;
  logoAposAIda: boolean;
  /** Ela comprou e não vai: o dia colado também não é uma opção. */
  naoViaja?: boolean;
}

/**
 * Voos ativos da pessoa entre estas cidades, neste sentido. Ônibus não conta: o aviso de
 * preço continua, com "vale trocar". Conexão de outra viagem também não. A passagem que ela
 * não vai usar conta quando ela não viaja, até a de ônibus; se vai de outro jeito, não.
 */
export function voosNoTrecho(
  trechos: TrechoDaPessoa[],
  rota: { origin: string; destination: string },
): VooNoTrecho[] {
  const ativos = trechos.filter((t) => t.status === "active");
  const voos = ativos.filter(resolveOTrecho);
  return voos
    .filter((t) => mesmasCidades(t, rota) && !emConexao(t, voos))
    .map((t) => ({
      dia: diaDaPartida(t),
      logoAposAIda: logoAposAIda(t, ativos),
      ...(t.sem_uso ? { naoViaja: true } : {}),
    }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

/**
 * Os dias da semana de um trecho, do primeiro ao último. O primeiro é o que vem depois do
 * maior intervalo sem dia nenhum: sexta, sábado e domingo começam na sexta.
 */
function emOrdem(dias: number[]): number[] {
  const d = [...new Set(dias)].sort((a, b) => a - b);
  if (!d.length) return [];
  const intervalo = (i: number) => (d[i] - d[(i + d.length - 1) % d.length] + 7) % 7 || 7;
  let primeiro = 0;
  for (let i = 1; i < d.length; i++) if (intervalo(i) > intervalo(primeiro)) primeiro = i;
  return [...d.slice(primeiro), ...d.slice(0, primeiro)];
}

/** As datas do trecho na semana cujo primeiro dia do trecho é `inicio`. */
export function datasDaPerna(dias: number[], inicio: string): string[] {
  const ordem = emOrdem(dias);
  return ordem.map((d) => addDays(inicio, (d - ordem[0] + 7) % 7));
}

/** Primeiro dia da semana (0 = domingo) do trecho; null sem dia nenhum. */
export const primeiroDiaDaPerna = (dias: number[]): number | null => emOrdem(dias)[0] ?? null;

const distancia = (datas: string[], dia: string) =>
  Math.min(...datas.map((d) => Math.abs(diffDays(d, dia))));

/**
 * Um trecho por semana: as datas dele na semana mais próxima do dia do voo. Um voo de
 * terça fica com a ida de domingo ou segunda anterior; um de sábado, com a seguinte. No
 * empate vale a semana anterior, a não ser que o voo venha logo depois da ida: a volta de
 * segunda de quem foi na própria segunda é a desta semana.
 */
export function pernaDaSemana(dias: number[], dia: string, logoAposAIda = false): string[] {
  const primeiro = primeiroDiaDaPerna(dias);
  if (primeiro === null) return [];
  const base = addDays(dia, -((weekday(dia) - primeiro + 7) % 7));
  const semanas = (logoAposAIda ? [7, 0, -7] : [-7, 0, 7]).map((n) =>
    datasDaPerna(dias, addDays(base, n)),
  );
  return semanas.reduce((melhor, datas) =>
    distancia(datas, dia) < distancia(melhor, dia) ? datas : melhor,
  );
}

/** Dias próximos (até um dia de intervalo) são a mesma viagem; segunda e quinta, duas. */
function viagensDaSemana(dias: number[]): number[][] {
  const grupos: number[][] = [];
  for (const d of emOrdem(dias)) {
    const grupo = grupos.at(-1);
    if (grupo && (d - grupo[grupo.length - 1] + 7) % 7 <= 2) grupo.push(d);
    else grupos.push([d]);
  }
  return grupos;
}

/** Os dias que o voo resolve pela regra do monitor, estejam ou não entre as datas dele. */
function diasQueResolve(rule: MonitorRule, voo: VooNoTrecho, holidays: HolidayEvent[]): string[] {
  const { dia } = voo;
  if (rule.kind === "dates") return voo.naoViaja ? [-1, 0, 1].map((n) => addDays(dia, n)) : [dia];
  if (rule.kind === "weekly") {
    const viagens = viagensDaSemana(rule.slots.map((s) => s.weekday));
    return viagens
      .map((dias) => pernaDaSemana(dias, dia, voo.logoAposAIda))
      .reduce<string[]>(
        (melhor, datas) => (distancia(datas, dia) < distancia(melhor, dia) ? datas : melhor),
        [],
      );
  }
  // No feriadão, cada trecho tem dois dias seguidos: um resolve o outro.
  return longWeekends(holidays, addDays(dia, -7), addDays(dia, 7))
    .map((lw) => diasDoFeriadao(rule.leg, lw))
    .filter((dias) => dias.includes(dia))
    .flat();
}

/** Das datas `alvos` do monitor, as que os voos já comprados resolvem. */
export function datasResolvidas(
  rule: MonitorRule,
  alvos: string[],
  voos: VooNoTrecho[],
  holidays: HolidayEvent[] = [],
): Set<string> {
  const dias = new Set(voos.flatMap((v) => [v.dia, ...diasQueResolve(rule, v, holidays)]));
  return new Set(alvos.filter((d) => dias.has(d)));
}
