/**
 * "Não viajo" (tabela da sétima entrega): os trechos da rotina que a pessoa disse que não
 * vai fazer. A marca guarda as cidades e o primeiro dia do trecho, e vale para a semana mais
 * próxima desse dia, mesmo que os dias do monitor mudem. Lógica pura.
 */
import { addDays } from "@/lib/holidays/dates";
import { cidadeDe, pernaDaSemana, primeiroDiaDaPerna } from "@/lib/prices/resolvidas";
import type { Rotina, Sentido } from "./semanas";
import { trabalhoDaRotina } from "./trabalho";

/** Um trecho da rotina numa semana, como fica gravado. */
export interface TrechoDaSemana {
  de: string;
  para: string;
  /** O primeiro dia do trecho naquela semana. */
  dia: string;
}
export interface SemViagem extends TrechoDaSemana {
  id: string;
}

/** O que as marcas dizem de um trecho. */
export interface Marcado {
  /** As marcas que valem; vazio: o trecho é cobrado. */
  marcas: string[];
  /** Marcas de um trecho vizinho já comprado, que saem se a pessoa marcar este de novo. */
  soltar: string[];
}

export const trechoDe = (s: Sentido, dia: string): TrechoDaSemana => ({
  de: cidadeDe(s.origin),
  para: cidadeDe(s.destination),
  dia,
});

type Qual = "ida" | "volta";
type PorSemana<T> = Record<Qual, Map<string, T[]>>;

/** As marcas de cada sentido, pelo primeiro dia do trecho. */
export function marcasPorSemana(s: Sentido | null, marcas: SemViagem[]): Map<string, string[]> {
  const mapa = new Map<string, string[]>();
  if (!s) return mapa;
  const { de, para } = trechoDe(s, "");
  for (const m of marcas) {
    if (m.de !== de || m.para !== para) continue;
    const [primeira] = pernaDaSemana(s.dias, m.dia);
    mapa.set(primeira, [...(mapa.get(primeira) ?? []), m.id]);
  }
  return mapa;
}

/**
 * Lê as marcas da rotina. Quem marcou a semana inteira e depois comprou um dos trechos vai
 * viajar: o outro volta a ser cobrado. O par é a ida e a volta da mesma semana e, quando a
 * semana de trabalho começa na volta, também a volta e a ida seguinte.
 */
export function leitorDasMarcas(
  rotina: Rotina,
  marcas: SemViagem[],
  voos: PorSemana<unknown>,
): (qual: Qual, dia: string) => Marcado {
  const marcadas = {
    ida: marcasPorSemana(rotina.ida, marcas),
    volta: marcasPorSemana(rotina.volta, marcas),
  };
  const primeiro = (s: Sentido | null) => primeiroDiaDaPerna(s?.dias ?? []) ?? 0;
  const ateAVolta = (primeiro(rotina.volta) - primeiro(rotina.ida) + 7) % 7;
  const tambemASeguinte = trabalhoDaRotina(rotina)?.chegada === "volta";
  const vizinhos = (qual: Qual, dia: string) => {
    const par = addDays(dia, qual === "ida" ? ateAVolta : -ateAVolta);
    return tambemASeguinte ? [par, addDays(par, qual === "ida" ? -7 : 7)] : [par];
  };
  return (qual, dia) => {
    const outro = qual === "ida" ? "volta" : "ida";
    const soltar = vizinhos(qual, dia).flatMap((d) =>
      voos[outro].has(d) ? (marcadas[outro].get(d) ?? []) : [],
    );
    return { marcas: soltar.length ? [] : (marcadas[qual].get(dia) ?? []), soltar };
  };
}
