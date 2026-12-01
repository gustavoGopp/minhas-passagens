import { airportTimeZone } from "@/lib/airports";
import { airlineName } from "./airlines";
import { DEFAULT_TZ } from "./draft";
import { utcToLocal } from "./time";

/**
 * Apresentação da tela da passagem (visual A3): o resumo ("Gol, ida e volta"), o
 * nome de cada trecho, o dia por extenso e onde foi comprada.
 */

type Trecho = { origin: string; destination: string; departs_at: string };

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const idaEVolta = (t: Trecho[]) =>
  t.length === 2 && t[0].origin === t[1].destination && t[0].destination === t[1].origin;

export function resumoDaPassagem(airline: string, trechos: Trecho[]): string {
  const como =
    trechos.length === 1
      ? "só ida"
      : idaEVolta(trechos)
        ? "ida e volta"
        : `${trechos.length} trechos`;
  return `${airlineName(airline)}, ${como}`;
}

export function nomesDosTrechos(trechos: Trecho[]): string[] {
  if (trechos.length === 1) return ["Ida"];
  if (idaEVolta(trechos)) return ["Ida", "Volta"];
  return trechos.map((_, i) => `Trecho ${i + 1}`);
}

/** "amanhã, quarta 02/12", "sexta 04/12" ou "domingo 03/01/2027". */
export function diaDoTrecho(t: Trecho, nowIso: string): string {
  const tz = airportTimeZone(t.origin) ?? DEFAULT_TZ;
  const dia = utcToLocal(t.departs_at, tz).slice(0, 10);
  const hoje = utcToLocal(nowIso, tz).slice(0, 10);
  const semana = SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()];
  const data = `${dia.slice(8, 10)}/${dia.slice(5, 7)}${dia.slice(0, 4) === hoje.slice(0, 4) ? "" : `/${dia.slice(0, 4)}`}`;
  const dias = Math.round((Date.parse(dia) - Date.parse(hoje)) / 86_400_000);
  const palavra = dias === 0 ? "hoje, " : dias === 1 ? "amanhã, " : "";
  return `${palavra}${semana} ${data}`;
}

const CANAL: Record<string, string> = {
  airline: "no site da companhia",
  agency: "numa agência online",
  miles: "com milhas",
  corporate: "pelo corporativo",
};

/** "18/11/2026, no site da companhia" ou "com milhas" (sem data). */
export function compradaEm(data: string | null, canal: string, vendedor: string | null): string {
  const onde = `${CANAL[canal] ?? canal}${vendedor ? ` (${vendedor})` : ""}`;
  return data ? `${data.split("-").reverse().join("/")}, ${onde}` : onde;
}

/** "04:30", ou "sábado 04:30" quando chega em outro dia (horário local de cada aeroporto). */
export function chegada(f: Trecho & { arrives_at: string | null }): string | null {
  if (!f.arrives_at) return null;
  const sai = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
  const chega = utcToLocal(f.arrives_at, airportTimeZone(f.destination) ?? DEFAULT_TZ);
  const dia = new Date(`${chega.slice(0, 10)}T12:00:00Z`).getUTCDay();
  return chega.slice(0, 10) === sai.slice(0, 10)
    ? chega.slice(11, 16)
    : `${SEMANA[dia]} ${chega.slice(11, 16)}`;
}
