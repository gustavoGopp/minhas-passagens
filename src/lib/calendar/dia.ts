import { addDays, isoDate } from "@/lib/holidays/dates";
import { flightLocalDate } from "@/lib/notify/holiday-events";
import { airportTimeZone } from "@/lib/airports";
import { isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { MONTH_NAMES, WEEKDAYS_LONG } from "./grid";

/**
 * Apresentação do Calendário (visual A3): o dia aberto no endereço (`?dia=`), o nome
 * do dia por extenso e o que marcar em cada dia da grade.
 */

const ERRO = { erro: "Essa data não existe" } as const;

/** "2026-12-24" vira o dia aberto; data que não existe é recusada com mensagem. */
export function lerDia(texto: string | undefined): { dia: string } | typeof ERRO | null {
  if (!texto) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return ERRO;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (ano < 1900 || ano > 2200 || mes < 1 || mes > 12 || dia < 1) return ERRO;
  const real = isoDate(ano, mes, dia);
  return real === texto ? { dia: real } : ERRO;
}

const diaDaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

/** "quinta, 24 de dezembro de 2026". */
export function nomeDoDia(dia: string): string {
  const mes = MONTH_NAMES[Number(dia.slice(5, 7)) - 1].toLowerCase();
  return `${WEEKDAYS_LONG[diaDaSemana(dia)]}, ${Number(dia.slice(8, 10))} de ${mes} de ${dia.slice(0, 4)}`;
}

export interface MarcasDoDia {
  viagens: { id: string; hora: string; rota: string; onibus: boolean }[];
  feriado: string | null;
  facultativo: string | null;
  /** Data que a própria pessoa acrescentou ("Aniversário da empresa"). */
  sua: string | null;
  /** Em poucas palavras: "2 reservas", "Horários se cruzam". */
  problema: string | null;
}

const vazio = (): MarcasDoDia => ({
  viagens: [],
  feriado: null,
  facultativo: null,
  sua: null,
  problema: null,
});
const juntar = (atual: string | null, nome: string) =>
  atual && !atual.split(", ").includes(nome) ? `${atual}, ${nome}` : (atual ?? nome);

export function marcasDoMes(input: {
  ano: number;
  mes: number;
  viagens: {
    id: string;
    origin: string;
    destination: string;
    departs_at: string;
    airline: string;
  }[];
  feriados: { name: string; date: string; endDate: string; kind: string; source: string }[];
  /** Linhas de `pendencias` (src/lib/trips/pendencias.ts); só as de um dia contam. */
  problemas: { key: string; texto: string }[];
}): Map<string, MarcasDoDia> {
  const prefixo = `${input.ano}-${String(input.mes).padStart(2, "0")}-`;
  const out = new Map<string, MarcasDoDia>();
  const dia = (d: string) => {
    const m = out.get(d) ?? vazio();
    out.set(d, m);
    return m;
  };

  for (const v of input.viagens) {
    const d = flightLocalDate(v);
    if (!d.startsWith(prefixo)) continue;
    dia(d).viagens.push({
      id: v.id,
      hora: utcToLocal(v.departs_at, airportTimeZone(v.origin) ?? DEFAULT_TZ).slice(11, 16),
      rota: `${v.origin} → ${v.destination}`,
      onibus: isBus(v.airline),
    });
  }
  for (const f of input.feriados) {
    const campo =
      f.kind === "holiday"
        ? "feriado"
        : f.kind === "optional"
          ? "facultativo"
          : f.source === "custom"
            ? "sua"
            : null;
    if (!campo) continue;
    for (let d = f.date; d <= f.endDate; d = addDays(d, 1))
      if (d.startsWith(prefixo)) dia(d)[campo] = juntar(dia(d)[campo], f.name);
  }
  for (const p of input.problemas) {
    const d = p.key.startsWith("dia:") ? p.key.slice(4) : "";
    if (d.startsWith(prefixo)) dia(d).problema = p.texto.split(" em ")[0];
  }
  for (const m of out.values()) m.viagens.sort((a, b) => a.hora.localeCompare(b.hora));
  return out;
}

/** Máximo do monitor de preço: 52 semanas (`horizon_weeks` em src/lib/prices/schema.ts). */
const SEMANAS_MAXIMAS = 52;

/**
 * Data em que dá para criar um monitor a partir do Calendário: de amanhã até 52
 * semanas. Devolve as semanas que o monitor precisa olhar para alcançar o dia.
 */
export function dataParaMonitor(
  texto: string | undefined,
  hoje: string,
): { dia: string; semanas: number } | null {
  const lido = lerDia(texto);
  if (!lido || !("dia" in lido)) return null;
  const dias = Math.round((Date.parse(lido.dia) - Date.parse(hoje)) / 86_400_000);
  if (dias < 1 || dias > SEMANAS_MAXIMAS * 7) return null;
  return { dia: lido.dia, semanas: Math.ceil(dias / 7) };
}
