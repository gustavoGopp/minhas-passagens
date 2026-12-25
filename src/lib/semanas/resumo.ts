/**
 * Resumo de domingo (tabela 3 da segunda entrega): uma mensagem por semana, com as
 * viagens dos próximos 7 dias, o check-in de cada uma e os trechos da rotina que faltam
 * comprar nas próximas 4 semanas, com o menor preço. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import type { HolidayEvent } from "@/lib/holidays";
import { addDays, weekday } from "@/lib/holidays/dates";
import type { NotifyEvent } from "@/lib/notify/events";
import { diaEHora } from "@/lib/prices/detalhe";
import { diaDaPartida } from "@/lib/prices/resolvidas";
import { airlineName } from "@/lib/trips/airlines";
import { checkinState } from "@/lib/trips/checkin";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { activeFlights, semRepetirPassageiro } from "@/lib/trips/rules";
import { utcToLocal } from "@/lib/trips/time";
import type { SemViagem } from "./sem-viagem";
import { proximasSemanas, type PrecoVisto, type Rotina } from "./semanas";
import { datasOu, ddmm, precoEmPalavras } from "./textos";

/** Quantas semanas o painel do Início e o resumo olham à frente. */
export const SEMANAS_A_FRENTE = 4;
const HORA_DO_RESUMO = "09:00";

/** O domingo do resumo, se está na hora: das 9h ao fim do dia. Senão, null. */
export function diaDoResumo(now: string, timeZone: string): string | null {
  const local = utcToLocal(now, timeZone);
  const dia = local.slice(0, 10);
  return weekday(dia) === 0 && local.slice(11, 16) >= HORA_DO_RESUMO ? dia : null;
}

/** A chave do aviso: um resumo por domingo. */
export const chaveDoResumo = (dia: string) => `resumo:${dia}`;

const local = (iso: string, timeZone: string) => {
  const l = utcToLocal(iso, timeZone);
  return diaEHora(l.slice(0, 10), l.slice(11, 16));
};

function checkinEmPalavras(f: FlightRow, now: string, timeZone: string): string | null {
  const c = checkinState(f, now);
  if (c.state === "open") return "Check-in aberto.";
  if (c.state === "done") return "Check-in feito.";
  if (c.state === "not_open") return `Check-in abre ${local(c.opensAt, timeZone)}.`;
  return null;
}

function titulo(viagens: number, faltam: number): string {
  const v = viagens === 0 ? "nenhuma viagem" : viagens === 1 ? "1 viagem" : `${viagens} viagens`;
  if (!faltam) return `Sua semana: ${v}`;
  return `Sua semana: ${v}, ${faltam === 1 ? "falta 1 trecho" : `faltam ${faltam} trechos`}`;
}

export function resumoDeDomingo(input: {
  rotina: Rotina | null;
  bookings: Pick<BookingRow, "id" | "status">[];
  flights: FlightRow[];
  precos: PrecoVisto[];
  holidays: HolidayEvent[];
  marcas?: SemViagem[];
  /** As linhas da compra de mentira (src/lib/mentira/placar.ts), a primeira é o título. */
  placar?: string[] | null;
  now: string;
  timeZone: string;
}): NotifyEvent | null {
  const { rotina, now, timeZone } = input;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  const fim = addDays(hoje, 6);
  // A semana que já acabou, com a volta marcada para hoje, não ocupa a vaga de uma das 4.
  const lidas = rotina ? proximasSemanas({ ...input, rotina, quantas: SEMANAS_A_FRENTE + 1 }) : [];
  const semanas = lidas.slice(0, SEMANAS_A_FRENTE + (lidas[0]?.fim < hoje ? 1 : 0));

  const nome = new Map<string, string>();
  for (const s of semanas) {
    if (s.ida?.tipo === "comprada") nome.set(s.ida.voo.id, "Ida");
    if (s.volta?.tipo === "comprada") nome.set(s.volta.voo.id, "Volta");
  }
  const viagens = semRepetirPassageiro(
    activeFlights(input.flights, new Map(input.bookings.map((b) => [b.id, b]))),
  )
    .filter((f) => Date.parse(f.departs_at) > Date.parse(now) && diaDaPartida(f) <= fim)
    .map((f) => {
      const quando = local(f.departs_at, airportTimeZone(f.origin) ?? timeZone);
      const linha = `${nome.get(f.id) ?? "Viagem"}: ${quando}, ${f.origin} → ${f.destination}, ${airlineName(f.airline)}.`;
      return [linha, checkinEmPalavras(f, now, timeZone)].filter(Boolean).join(" ");
    });

  const faltam = semanas.flatMap((s) =>
    (
      [
        ["Ida", s.ida],
        ["Volta", s.volta],
      ] as const
    ).flatMap(([qual, p]) => {
      if (p?.tipo !== "falta") return [];
      const preco = p.preco ? precoEmPalavras(p.preco, now, timeZone) : "sem preço ainda";
      return [`${qual} de ${datasOu(p.datas)}: ${preco}.`];
    }),
  );
  if (!viagens.length && !faltam.length) return null;

  const blocos = [
    viagens.length ? [`Esta semana (${ddmm(hoje)} a ${ddmm(fim)})`, ...viagens] : [],
    faltam.length ? ["Falta comprar", ...faltam] : [],
    input.placar ?? [],
  ].filter((b) => b.length);
  return {
    key: chaveDoResumo(hoje),
    title: titulo(viagens.length, faltam.length),
    body: blocos.map((b) => b.join("\n")).join("\n\n"),
    path: "/app/semanas",
    urgent: false,
  };
}
