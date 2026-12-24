/**
 * Datas de um monitor que a pessoa já resolveu comprando a passagem: saem dos avisos de
 * preço e das buscas no Google (tabela 2 da segunda entrega). Quem comprou a ida de
 * segunda não precisa do preço de domingo da mesma semana. Lógica pura.
 */
import { airportTimeZone, findAirport } from "@/lib/airports";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { isBus } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";
import type { TrechoDaPessoa } from "./calendario";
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

/**
 * Dias em que a pessoa já tem voo ativo entre estas cidades, neste sentido. Ônibus não
 * conta: o aviso de preço continua, com "vale trocar".
 */
export function diasDeVooNoTrecho(
  trechos: TrechoDaPessoa[],
  rota: { origin: string; destination: string },
): string[] {
  const dias = trechos
    .filter((t) => t.status === "active" && !isBus(t.airline) && mesmasCidades(t, rota))
    .map(diaDaPartida);
  return [...new Set(dias)].sort();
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

/**
 * Um trecho por semana: as datas dele na semana mais próxima do dia do voo. Um voo de
 * terça fica com a ida de domingo ou segunda anterior; um de sábado, com a seguinte.
 */
export function pernaDaSemana(dias: number[], dia: string): string[] {
  const primeiro = primeiroDiaDaPerna(dias);
  if (primeiro === null) return [];
  const base = addDays(dia, -((weekday(dia) - primeiro + 7) % 7));
  const distancia = (datas: string[]) => Math.min(...datas.map((d) => Math.abs(diffDays(d, dia))));
  return [-7, 0, 7]
    .map((n) => datasDaPerna(dias, addDays(base, n)))
    .reduce((melhor, datas) => (distancia(datas) < distancia(melhor) ? datas : melhor));
}

/** Das datas `alvos` do monitor, as que os voos já comprados resolvem. */
export function datasResolvidas(
  rule: MonitorRule,
  alvos: string[],
  diasDeVoo: string[],
): Set<string> {
  const resolvidas = new Set<string>();
  for (const dia of diasDeVoo) {
    if (rule.kind === "weekly") {
      const dias = rule.slots.map((s) => s.weekday);
      for (const d of pernaDaSemana(dias, dia)) if (alvos.includes(d)) resolvidas.add(d);
    } else if (alvos.includes(dia)) {
      // No feriadão, cada trecho tem dois dias seguidos: um resolve o outro.
      const vizinhos = rule.kind === "holiday" ? [addDays(dia, -1), addDays(dia, 1)] : [];
      for (const d of [dia, ...vizinhos]) if (alvos.includes(d)) resolvidas.add(d);
    }
  }
  return resolvidas;
}
