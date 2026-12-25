import { airportTimeZone } from "@/lib/airports";
import { isBus } from "@/lib/trips/airlines";
import type { SemUso } from "@/lib/trips/sem-uso";
import { utcToLocal } from "@/lib/trips/time";

/**
 * Datas de voo em que a pessoa já tem ônibus na mesma rota: o preço de voo
 * nessas datas ganha o destaque "vale trocar". Conta o dia da partida do ônibus
 * e o dia seguinte (o ônibus noturno chega de manhã). Exemplos aprovados em
 * `onibus-no-dia.test.ts`.
 */
export const AVISO_DE_ONIBUS = "você tem ônibus nesse dia: vale trocar";

/** "Vale trocar" só com o voo no preço-alvo; fora dele, só o lembrete do ônibus. */
export function avisoDeOnibus(noAlvo: boolean): string {
  return noAlvo ? AVISO_DE_ONIBUS : "você tem ônibus nesse dia";
}

export interface TrechoDeOnibus {
  airline: string;
  origin: string;
  destination: string;
  departs_at: string;
  /** Situação da passagem do trecho; só a ativa conta. */
  status: string;
  /** "Não vou usar" (src/lib/trips/sem-uso.ts): esse ônibus ela não pega. */
  sem_uso?: SemUso | null;
}

function diaSeguinte(dia: string): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export function datasComOnibus(
  trechos: TrechoDeOnibus[],
  monitor: { origin: string; destination: string },
  nowIso: string,
): Set<string> {
  const datas = new Set<string>();
  const agora = Date.parse(nowIso);
  for (const t of trechos) {
    if (!isBus(t.airline) || t.status !== "active" || t.sem_uso) continue;
    if (t.origin.trim() !== monitor.origin.trim()) continue;
    if (t.destination.trim() !== monitor.destination.trim()) continue;
    if (Date.parse(t.departs_at) <= agora) continue;
    const tz = airportTimeZone(t.origin.trim()) ?? "America/Sao_Paulo";
    const dia = utcToLocal(t.departs_at, tz).slice(0, 10);
    datas.add(dia);
    datas.add(diaSeguinte(dia));
  }
  return datas;
}
