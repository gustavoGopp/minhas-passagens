/**
 * Resumo de domingo (tabela 3 da segunda entrega): uma mensagem por semana, com as
 * viagens dos próximos 7 dias, o check-in de cada uma e as compras da semana (`compras.ts`),
 * que tomaram o lugar da lista "Falta comprar" em 25/12/2026. Lógica pura.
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
import { comprasDaSemana, linhasDoResumo, semanasPerto, type MonitorComTeto } from "./compras";
import { conselheiro, linhasDoOnibus } from "./conselho";
import {
  proximasSemanas,
  SEMANAS_A_FRENTE,
  SEMANAS_DO_INICIO,
  type PrecoVisto,
  type Rotina,
} from "./semanas";
import { ddmm } from "./textos";
import { achadoDoTrecho, type Achado } from "./tudo-certo";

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
  monitores: MonitorComTeto[];
  bookings: Pick<BookingRow, "id" | "status">[];
  flights: FlightRow[];
  precos: PrecoVisto[];
  holidays: HolidayEvent[];
  marcas?: SemViagem[];
  /** Passagens do e-mail à espera da confirmação; null: não deu para ler. */
  achados: Achado[] | null;
  /** O que não era para agora: problema em viagem longe, crédito, passagem por conferir. */
  pendencias?: string[];
  /** As linhas da compra de mentira (src/lib/mentira/placar.ts), a primeira é o título. */
  placar?: string[] | null;
  now: string;
  timeZone: string;
}): NotifyEvent | null {
  const { rotina, now, timeZone, pendencias = [] } = input;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  const fim = addDays(hoje, 6);
  const semanas = rotina
    ? semanasPerto(proximasSemanas({ ...input, rotina, quantas: SEMANAS_A_FRENTE + 1 }), hoje)
    : [];
  const compras = rotina ? comprasDaSemana({ ...input, rotina }) : null;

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

  const faltam = semanas.flatMap((s) => [s.ida, s.volta]).filter((p) => p?.tipo === "falta").length;
  const onibus = rotina
    ? linhasDoOnibus(
        proximasSemanas({ ...input, rotina, quantas: SEMANAS_DO_INICIO }),
        conselheiro({ ...input, hoje }),
        (t) => !input.achados || !!achadoDoTrecho(input.achados, t),
      ).map((l) => `${l.texto}.`)
    : [];
  // A linha do ônibus aproveita o resumo que já sai: sozinha, não gera mensagem.
  const daRotina = Boolean(viagens.length || faltam || compras?.sugestoes.length);
  if (!daRotina && !pendencias.length) return null;

  const blocos = [
    viagens.length ? [`Esta semana (${ddmm(hoje)} a ${ddmm(fim)})`, ...viagens] : [],
    pendencias.length || onibus.length ? ["Para resolver", ...pendencias, ...onibus] : [],
    compras ? linhasDoResumo(compras, now, timeZone) : [],
    input.placar ?? [],
  ].filter((b) => b.length);
  const path = daRotina ? "/app/viagens" : "/app";
  return {
    key: chaveDoResumo(hoje),
    title: titulo(viagens.length, faltam),
    body: blocos.map((b) => b.join("\n")).join("\n\n"),
    path,
    urgent: false,
    botoes: [
      ...(daRotina && compras ? [{ rotulo: "Ver as compras", href: path }] : []),
      ...(pendencias.length ? [{ rotulo: "Resolver", href: "/app" }] : []),
    ],
  };
}
