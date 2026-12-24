/**
 * "Não viajo" (tabela da sétima entrega): os trechos da rotina que a pessoa disse que não
 * vai fazer. A marca guarda as cidades e o primeiro dia do trecho, e vale para a semana mais
 * próxima desse dia, mesmo que os dias do monitor mudem. Lógica pura.
 */
import { addDays, weekday } from "@/lib/holidays/dates";
import { cidadeDe, pernaDaSemana, primeiroDiaDaPerna, type Trajeto } from "@/lib/prices/resolvidas";
import type { Rotina, Sentido } from "./semanas";
import { trabalhoDaRotina } from "./trabalho";
import { voosDoSentido } from "./voos-do-sentido";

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
  /** Marcas que perderam o efeito com uma compra e saem se a pessoa marcar este de novo. */
  soltar: string[];
}

export const trechoDe = (s: Sentido, dia: string): TrechoDaSemana => ({
  de: cidadeDe(s.origin),
  para: cidadeDe(s.destination),
  dia,
});

type Qual = "ida" | "volta";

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
 * A rotina com os dois sentidos: o que está sem monitor (desligado, por exemplo) sai das
 * marcas dele, para o app ainda saber que aquele trecho foi comprado.
 */
function comOsDoisSentidos(rotina: Rotina, marcas: SemViagem[]): Rotina {
  const { ida, volta } = rotina;
  const contrario = (s: Sentido): Sentido | null => {
    const { de, para } = trechoDe(s, "");
    const marca = marcas.find((m) => m.de === para && m.para === de);
    if (!marca) return null;
    return {
      origin: s.destination,
      destination: s.origin,
      dias: [weekday(marca.dia)],
      slots: [],
      monitores: [],
    };
  };
  return { ida: ida ?? (volta && contrario(volta)), volta: volta ?? (ida && contrario(ida)) };
}

/**
 * Lê as marcas da rotina. Quem marcou a semana inteira e depois comprou um dos trechos vai
 * viajar: o outro volta a ser cobrado. O par é a ida e a volta da mesma semana e, quando a
 * semana de trabalho começa na volta, também a volta e a ida seguinte.
 */
export function leitorDasMarcas(
  comMonitor: Rotina,
  marcas: SemViagem[],
  ativos: Trajeto[],
): (qual: Qual, dia: string) => Marcado {
  if (!marcas.length) return () => ({ marcas: [], soltar: [] });
  const rotina = comOsDoisSentidos(comMonitor, marcas);
  const voos = {
    ida: voosDoSentido(rotina.ida, ativos),
    volta: voosDoSentido(rotina.volta, ativos),
  };
  const marcadas = {
    ida: marcasPorSemana(rotina.ida, marcas),
    volta: marcasPorSemana(rotina.volta, marcas),
  };
  const primeiro = (s: Sentido | null) => primeiroDiaDaPerna(s?.dias ?? []) ?? 0;
  const ateAVolta = (primeiro(rotina.volta) - primeiro(rotina.ida) + 7) % 7;
  // Com um sentido sem monitor não dá para saber onde a semana de trabalho começa: na
  // dúvida, cobra (marcar de novo é um toque).
  const incompleta = !comMonitor.ida || !comMonitor.volta;
  const tambemASeguinte = incompleta || trabalhoDaRotina(rotina)?.chegada === "volta";
  const vizinhos = (qual: Qual, dia: string) => {
    const par = addDays(dia, qual === "ida" ? ateAVolta : -ateAVolta);
    return tambemASeguinte ? [par, addDays(par, qual === "ida" ? -7 : 7)] : [par];
  };
  return (qual, dia) => {
    const outro = qual === "ida" ? "volta" : "ida";
    const comprados = vizinhos(qual, dia).filter(
      (d) => voos[outro].has(d) && marcadas[outro].has(d),
    );
    if (!comprados.length) return { marcas: marcadas[qual].get(dia) ?? [], soltar: [] };
    // Sai também a marca já vencida do outro vizinho da compra: sem isso, ela voltaria a
    // valer sozinha quando a marca do trecho comprado fosse apagada.
    const vencidos = comprados
      .flatMap((d) => vizinhos(outro, d))
      .filter((d) => d !== dia && !voos[qual].has(d));
    return {
      marcas: [],
      soltar: [
        ...comprados.flatMap((d) => marcadas[outro].get(d) ?? []),
        ...vencidos.flatMap((d) => marcadas[qual].get(d) ?? []),
      ],
    };
  };
}
