/**
 * O que chama atenção numa compra enquanto ainda dá para desistir (linhas 1 a 8 da tabela
 * aprovada em 24/12/2026): repetida, fora da rotina, outro aeroporto, semana marcada com
 * "Não viajo" ou feriado. Compra normal não gera aviso. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { costume } from "@/lib/dia-do-voo/voos";
import { folgaEm, nomeDoFeriado, type HolidayEvent } from "@/lib/holidays";
import { addDays, weekday } from "@/lib/holidays/dates";
import { TELA_DE_IMPORTAR, type MudancaDeVoo } from "@/lib/mail/mudancas";
import { diaEHora } from "@/lib/prices/detalhe";
import {
  cidadeDe,
  diaDaPartida,
  emConexao,
  logoAposAIda,
  mesmasCidades,
  pernaDaSemana,
} from "@/lib/prices/resolvidas";
import { describeRule, WEEKDAYS_PT } from "@/lib/prices/rule";
import { alertasDaPessoa } from "@/lib/semanas/repetidas";
import { leitorDasMarcas, type SemViagem } from "@/lib/semanas/sem-viagem";
import type { Rotina } from "@/lib/semanas/semanas";
import { ddmm } from "@/lib/semanas/textos";
import { diasDoTrecho, trabalhoDaRotina } from "@/lib/semanas/trabalho";
import { voosDoSentido } from "@/lib/semanas/voos-do-sentido";
import { airlineName, isBus } from "@/lib/trips/airlines";
import {
  DEFAULT_TZ,
  draftSchema,
  rowsFromDraft,
  type BookingRow,
  type FlightRow,
} from "@/lib/trips/draft";
import { activeFlights, semRepetirPassageiro, type TripAlert } from "@/lib/trips/rules";
import { emUso } from "@/lib/trips/sem-uso";
import { utcToLocal } from "@/lib/trips/time";
import { prazoParaDesistir, textoDoPrazo, type Compra, type Prazo } from "./desistencia";

export interface EntradaDosAvisos {
  compras: Compra[];
  bookings: BookingRow[];
  flights: FlightRow[];
  rotina: Rotina | null;
  marcas: SemViagem[];
  holidays: HolidayEvent[];
  homeCity: string | null;
  now: string;
}

const REPETIDA: TripAlert["type"][] = ["duplicate", "repeated_leg", "bus_and_flight"];
const horaDe = (f: FlightRow) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ).slice(11, 16);

interface Recente extends Compra {
  /** A passagem no app ou, por conferir, um id só para esta conta. */
  reserva: string;
  prazo: Prazo;
  voos: FlightRow[];
}

/** As compras no prazo; as que só estão no Gmail entram na conta como se já importadas. */
function comLinhas(e: EntradaDosAvisos) {
  const bookings = [...e.bookings];
  const flights = [...e.flights];
  const recentes = e.compras.flatMap((c): Recente[] => {
    const prazo = prazoParaDesistir(c, e.now);
    if (!prazo) return [];
    if (c.bookingId) {
      const voos = e.flights.filter((f) => f.booking_id === c.bookingId && emUso(f));
      return [{ ...c, prazo, reserva: c.bookingId, voos }];
    }
    const lido = draftSchema.safeParse(c.draft);
    if (!lido.success) return [];
    const reserva = `gmail:${c.chave}`;
    const linhas = rowsFromDraft(lido.data);
    const voos = linhas.flights.map((f, i): FlightRow => ({
      ...f,
      id: `${reserva}:${i}`,
      booking_id: reserva,
      checkin_done: false,
    }));
    bookings.push({ ...linhas.booking, id: reserva });
    flights.push(...voos);
    return [{ ...c, prazo, reserva, voos }];
  });
  const status = new Map(bookings.map((b) => [b.id, b]));
  return { bookings, flights, recentes, ativos: activeFlights(flights, status) };
}

function repetida(
  c: Recente,
  alertas: TripAlert[],
  { recentes, ativos }: ReturnType<typeof comLinhas>,
): string[] {
  const doVoo = new Map(ativos.map((f) => [f.id, f]));
  return alertas.flatMap((a) => {
    if (!REPETIDA.includes(a.type) || !a.bookingIds.includes(c.reserva)) return [];
    // Duas compras de hoje repetidas entre si: só a última é a que sobra.
    const depois = recentes.some(
      (r) =>
        r !== c &&
        a.bookingIds.includes(r.reserva) &&
        Date.parse(r.recebidoEm) > Date.parse(c.recebidoEm),
    );
    if (depois) return [];
    if (a.type === "repeated_leg") return [`${a.title}.`];
    const daqui = c.voos.find((f) => a.flightIds.includes(f.id));
    const outros = semRepetirPassageiro(
      a.flightIds.flatMap((id) => doVoo.get(id) ?? []).filter((f) => f.booking_id !== c.reserva),
    ).filter(
      (f) =>
        // No mesmo voo, com um dos dois só no Gmail, quem sabe se são dois bilhetes ou dois
        // e-mails da mesma compra é src/lib/mail/dois-bilhetes.ts.
        !(
          daqui &&
          f.airline === daqui.airline &&
          Date.parse(f.departs_at) === Date.parse(daqui.departs_at) &&
          [c.reserva, f.booking_id].some((id) => id.startsWith("gmail:"))
        ),
    );
    if (!outros.length || !daqui) return [];
    const quais = outros.map((f) => `${airlineName(f.airline)} das ${horaDe(f)}`).join(", ");
    return [
      `Já existe outra passagem ${daqui.origin} → ${daqui.destination} para ${ddmm(diaDaPartida(daqui))}: ${quais}.`,
    ];
  });
}

/** O que este voo tem de diferente da rotina da pessoa. */
function foraDoComum(f: FlightRow, e: EntradaDosAvisos, ativos: FlightRow[]): string[] {
  const { rotina, holidays } = e;
  if (isBus(f.airline) || emConexao(f, ativos)) return [];
  const motivos = costume(f, ativos, e.homeCity).diferente.map((d) =>
    d.startsWith("é ") ? `O aeroporto ${d}.` : `O voo ${d}.`,
  );
  if (!rotina) return motivos;
  const outros = semRepetirPassageiro(ativos.filter((v) => v.booking_id !== f.booking_id));
  const voos = {
    ida: voosDoSentido(rotina.ida, outros),
    volta: voosDoSentido(rotina.volta, outros),
  };
  const trabalho = trabalhoDaRotina(rotina);
  for (const qual of ["ida", "volta"] as const) {
    const s = rotina[qual];
    if (!s || !mesmasCidades(s, f)) continue;
    const [dia, hora] = [diaDaPartida(f), horaDe(f)];
    const datas = pernaDaSemana(s.dias, dia, logoAposAIda(f, ativos));
    if (leitorDasMarcas(rotina, e.marcas, outros)(qual, datas[0]).marcas.length)
      motivos.push("Você marcou “Não viajo” nessa semana.");
    const dias = diasDoTrecho({ trabalho, qual, datas, voos, holidays });
    if (!dias) {
      motivos.push(
        `A semana é quase toda de feriado em ${cidadeDe(trabalho?.daChegada.destination ?? f.destination)}.`,
      );
      continue;
    }
    const limite = dias.ate.get(dia);
    const noCostume = limite
      ? hora <= limite
      : dias.datas.includes(dia) &&
        s.slots.some((x) => x.weekday === weekday(dia) && x.from <= hora && hora <= x.to);
    if (!noCostume)
      motivos.push(
        `Foi isso mesmo? Sua ${qual} costuma ser ${describeRule({ kind: "weekly", slots: s.slots })}.`,
      );
    if (trabalho && qual === trabalho.chegada) {
      let util = dia;
      while ([0, 6].includes(weekday(util))) util = addDays(util, 1);
      const feriado = holidays.find(
        (h) => h.date <= util && h.endDate >= util && folgaEm(h, trabalho.lugar),
      );
      if (feriado)
        motivos.push(
          `${maiuscula(WEEKDAYS_PT[weekday(util)])}, ${ddmm(util)}, é feriado: ${nomeDoFeriado(feriado)}.`,
        );
    }
  }
  return motivos;
}

const maiuscula = (t: string) => t[0].toUpperCase() + t.slice(1);

export function avisosDeCompra(e: EntradaDosAvisos): MudancaDeVoo[] {
  const conta = comLinhas(e);
  if (!conta.recentes.length) return [];
  const alertas = alertasDaPessoa({ ...e, bookings: conta.bookings, flights: conta.flights });
  const doApp = alertasDaPessoa({ ...e, bookings: e.bookings, flights: e.flights });
  return conta.recentes.flatMap((c): MudancaDeVoo[] => {
    const repete = repetida(c, alertas, conta);
    const motivos = new Set([
      ...repete,
      ...semRepetirPassageiro(c.voos).flatMap((f) => foraDoComum(f, e, conta.ativos)),
    ]);
    const primeiro = [...c.voos].sort((a, b) => a.departs_at.localeCompare(b.departs_at))[0];
    if (!motivos.size || !primeiro) return [];
    return [
      {
        key: `compra:${c.chave}`,
        titulo: `Confira a compra de ${diaEHora(diaDaPartida(primeiro), horaDe(primeiro))}, ${primeiro.origin} → ${primeiro.destination}`,
        texto: [...motivos].join(" "),
        fecho: textoDoPrazo(c.prazo, c.draft),
        urgente: false,
        expira: c.prazo.ate,
        emails: c.emails,
        path: c.bookingId ? `/app/passagens/${c.bookingId}` : TELA_DE_IMPORTAR,
        // O aviso de repetida de sempre volta quando o prazo acaba, se nada mudou.
        cobre: repete.length
          ? doApp
              .filter((a) => REPETIDA.includes(a.type) && a.bookingIds.includes(c.reserva))
              .map((a) => a.key)
          : [],
      },
    ];
  });
}
