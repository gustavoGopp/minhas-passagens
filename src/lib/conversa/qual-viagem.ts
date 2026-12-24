/** Qual viagem a pessoa quis dizer: a da IA, conferida com o que está na frase. Lógica pura. */
import { addDays, weekday } from "@/lib/holidays/dates";
import { mesmasCidades } from "@/lib/prices/resolvidas";
import type { FlightRow } from "@/lib/trips/draft";
import { doCodigo, partidaLocal, type Contexto } from "./contexto";
import {
  combinaComAHora,
  combinaComODia,
  combinaComODiaDaSemana,
  companhiasDitas,
  type Dito,
} from "./datas-da-frase";
import type { Entendido } from "./schema";

/** Os trechos apontados pela IA, sem repetição; código que não existe é ignorado. */
export const apontadas = (e: Entendido, c: Contexto) => [
  ...new Set(e.viagens.flatMap((v) => doCodigo("v", v, c.viagens) ?? [])),
];
const diaDa = (f: FlightRow) => partidaLocal(f).slice(0, 10);
const sentidoDe = (f: FlightRow, c: Contexto) =>
  c.rotina?.ida && mesmasCidades(c.rotina.ida, f)
    ? "ida"
    : c.rotina?.volta && mesmasCidades(c.rotina.volta, f)
      ? "volta"
      : null;
/** O trecho combina com o dia, a hora, o sentido e a companhia que a pessoa disse? */
export function combina(frase: string, d: Dito, f: FlightRow, c: Contexto) {
  const dia = diaDa(f);
  const sentido = sentidoDe(f, c);
  const companhias = companhiasDitas(frase);
  // "O voo da semana do dia 14" é qualquer um daquela semana.
  const daSemana = /semana/i.test(frase) && d.datas.length > 0;
  const diasDe = (v: FlightRow) => (daSemana ? semanaDoDia(diaDa(v)) : [diaDa(v)]);
  return (
    combinaComODia(d, diasDe(f), c.viagens.map(diasDe), "algum") &&
    (!companhias.length || companhias.includes(f.airline)) &&
    combinaComODiaDaSemana(d, [dia]) &&
    combinaComAHora(d, partidaLocal(f)) &&
    (!d.sentido || !sentido || d.sentido === sentido) &&
    (d.semana === null || naSemana(f, addDays(c.hoje, 7 * d.semana)))
  );
}
const semanaDoDia = (dia: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(domingoDe(dia), i));
const domingoDe = (dia: string) => addDays(dia, -weekday(dia));
const naSemana = (f: FlightRow, dia: string) => domingoDe(diaDa(f)) === domingoDe(dia);
