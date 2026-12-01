/**
 * Textos da tela de um monitor: alvo, frequência e última checagem em palavras,
 * sem "requisições", "provedor" nem "± R$". Lógica pura.
 */
import { weekday } from "@/lib/holidays/dates";
import { airlineName } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";
import { nearThreshold } from "./alerts";
import { emLista, FREQUENCIA } from "./formulario";
import { reaisCurtos } from "./lista";
import { avisoDeOnibus } from "./onibus-no-dia";
import { WEEKDAYS_PT } from "./rule";
import type { MonitorConfig } from "./types";

/** "seg 07/12 às 06:10" (ou só "seg 07/12"). */
export function diaEHora(data: string, hora?: string): string {
  const dia = `${WEEKDAYS_PT[weekday(data)].slice(0, 3)} ${data.slice(8, 10)}/${data.slice(5, 7)}`;
  return hora ? `${dia} às ${hora}` : dia;
}

/** "Alvo R$ 250; avisa “perto do alvo” até R$ 300 · Azul, Gol e LATAM · só direto". */
export function alvoEmPalavras(
  m: Pick<
    MonitorConfig,
    | "target_cents"
    | "margin_cents"
    | "margin_pct"
    | "airlines"
    | "allow_connections"
    | "max_duration_min"
  >,
): string {
  const perto = nearThreshold(m);
  const alvo =
    perto > m.target_cents
      ? `Alvo ${reaisCurtos(m.target_cents)}; avisa “perto do alvo” até ${reaisCurtos(perto)}`
      : `Alvo ${reaisCurtos(m.target_cents)}`;
  return [
    alvo,
    m.airlines.length ? emLista(m.airlines.map(airlineName)) : "Todas as companhias",
    m.allow_connections ? "com conexão" : "só direto",
    m.max_duration_min ? `até ${m.max_duration_min} min de voo` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Checa todo dia às 7h, pelas próximas 8 semanas. Próxima checagem: qua 02/12 às 07:05." */
export function frequenciaEmPalavras(
  m: Pick<MonitorConfig, "frequency" | "horizon_weeks"> & {
    active: boolean;
    next_check_at: string | null;
  },
  timeZone: string,
): string {
  const semanas =
    m.horizon_weeks === 1 ? "pela próxima semana" : `pelas próximas ${m.horizon_weeks} semanas`;
  const base = `Checa ${FREQUENCIA[m.frequency]}, ${semanas}.`;
  if (!m.active) return `${base} Pausado.`;
  if (!m.next_check_at) return base;
  const local = utcToLocal(m.next_check_at, timeZone);
  return `${base} Próxima checagem: ${diaEHora(local.slice(0, 10), local.slice(11, 16))}.`;
}

/** "Última checagem: ter 01/12 às 16:09. 6 de 16 datas com preço nos seus horários." */
export function ultimaChecagemEmPalavras(
  c: { checked_at: string; dates_matched: number; target_dates: number },
  timeZone: string,
): string {
  const local = utcToLocal(c.checked_at, timeZone);
  const datas = c.target_dates === 1 ? "data" : "datas";
  return `Última checagem: ${diaEHora(local.slice(0, 10), local.slice(11, 16))}. ${c.dates_matched} de ${c.target_dates} ${datas} com preço nos seus horários.`;
}

/** Notas embaixo de um preço: feriado perto e ônibus no mesmo dia. */
export function notasDoPreco(p: {
  feriadoPerto: boolean;
  onibus: boolean;
  noAlvo: boolean;
}): string[] {
  const notas: string[] = [];
  if (p.feriadoPerto)
    notas.push("Feriado perto: o preço tende a subir e fica fora da média de 30 dias.");
  if (p.onibus) {
    const aviso = avisoDeOnibus(p.noAlvo);
    notas.push(`${aviso[0].toUpperCase()}${aviso.slice(1)}.`);
  }
  return notas;
}
