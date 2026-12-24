import { listAirports } from "@/lib/airports";
import { TRAVEL_SENDERS } from "./gmail";

/**
 * Pré-filtro sem IA (grátis): decide quais e-mails valem a extração com o Haiku.
 * Duas etapas: pelo cabeçalho (remetente, assunto, lista de e-mails) e pelo corpo
 * (sinais de compra). Puro e testado.
 */

export type MailClass = "confirmation" | "change" | "cancellation" | "checkin" | "credit" | "other";

const BOOKING_WORDS =
  /\b(localizador|c[óo]digo d[ae] reserva|reserva|confirma[çc][ãa]o|compra|bilhete|e-?ticket|itiner[áa]rio|check-?in|cart[ãa]o de embarque|cancelad[ao]|cancelamento|remarca[çc][ãa]o|altera[çc][ãa]o|reembolso|cr[ée]dito|voucher|emiss[ãa]o|pedido)\b/i;
const PROMO_WORDS =
  /\b(ofertas?|promo[çc][ãa]o|promo[çc][õo]es|promo|descontos?|imperd[íi]vel|black ?friday|cupom|liquida|aproveite|s[óo] hoje|newsletter|% ?off)\b|a partir de r\$/i;

/** A companhia mudou, atrasou, reacomodou ou cancelou o voo (issue 123). */
const CHANGE_WORDS =
  /\b(alterad[ao]s?|altera[çc][õo]es|altera[çc][ãa]o|alteramos|mudan[çc]as?|mudou|mudaram|mudamos|reprogramad[ao]s?|reprograma[çc][ãa]o|reprogramamos|reacomodad[ao]s?|reacomoda[çc][ãa]o|remarcad[ao]s?|remarca[çc][ãa]o|antecipad[ao]s?|antecipamos|adiad[ao]s?|adiamos|atrasad[ao]s?|atrasos?|novo hor[áa]rio|informa[çc][ãa]o importante sobre (o )?seu voo|changed?|rescheduled|delayed)(?![\wÀ-ÿ])/i;
const CANCEL_WORDS = /cancelad[ao]|cancelamento|cancelamos|\bcancell?ed\b/i;
const CONFIRMED_WORDS = /\bconfirmad[ao]s?\b/i;
const TRIP_WORDS = /\b(voos?|v[ôo]os?|viage(m|ns)|passage(m|ns)|embarque|flights?)\b/i;
/** "Seu voo", "sua viagem": fala da viagem da pessoa, mesmo com jeito de propaganda. */
const OWN_TRIP = /\b(seus?|suas?|your)\s+(voos?|v[ôo]os?|viage(m|ns)|passage(m|ns)|flights?)\b/i;

export function senderDomain(from: string): string {
  const m = /@([a-z0-9.-]+)/i.exec(from);
  return (m?.[1] ?? "").toLowerCase();
}

export function isTravelSender(domain: string): boolean {
  return TRAVEL_SENDERS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Etapa 1 (cabeçalho): descarta propaganda; mantém o que pode ser passagem. */
export function headerDecision(h: {
  from: string;
  subject: string;
  listUnsubscribe: boolean;
}): "candidate" | "skip" {
  const booking = BOOKING_WORDS.test(h.subject);
  const promo = PROMO_WORDS.test(h.subject);
  const change = CHANGE_WORDS.test(h.subject) || CANCEL_WORDS.test(h.subject);
  // "Seu voo foi alterado: aproveite para escolher outro sem custo" não é propaganda.
  if (change && OWN_TRIP.test(h.subject)) return "candidate";
  if (booking && !promo) return "candidate";
  if (promo && !booking) return "skip";
  // "Seu voo foi alterado" e "Sua viagem está confirmada" passam mesmo com o cabeçalho de
  // lista, que as companhias põem em tudo. De quem não é da área, só se falar de viagem:
  // a leitura automática vê todos os e-mails novos, e "Mudança de horário da reunião" não
  // é assunto deste app.
  const travel = isTravelSender(senderDomain(h.from));
  if ((change || CONFIRMED_WORDS.test(h.subject)) && (travel || TRIP_WORDS.test(h.subject)))
    return "candidate";
  // Lista de e-mails (newsletter) sem palavra de compra no assunto: propaganda.
  if (h.listUnsubscribe && !booking) return "skip";
  return travel ? "candidate" : booking ? "candidate" : "skip";
}

const IATA_CODES = new Set(listAirports().map((a) => a.iata));
const LOCATOR =
  /\b(?:localizador|c[óo]digo d[ae] reserva|reserva|pnr|record locator)\s*[:#nº°.\-]*\s*([A-Z0-9]{5,8})\b/i;
const FLIGHT_NUMBER = /\b(AD|G3|LA|JJ|TP|CM|AR|AV)\s?-?\d{3,4}\b/;
const MONEY = /R\$\s?\d/;

export interface BodySignals {
  locator: string | null;
  airports: string[];
  flightNumber: boolean;
  money: boolean;
}

export function bodySignals(text: string): BodySignals {
  const airports = [
    ...new Set((text.match(/\b[A-Z]{3}\b/g) ?? []).filter((c) => IATA_CODES.has(c))),
  ];
  return {
    locator: LOCATOR.exec(text)?.[1]?.toUpperCase() ?? null,
    airports,
    flightNumber: FLIGHT_NUMBER.test(text),
    money: MONEY.test(text),
  };
}

/**
 * Etapa 2 (corpo): pelo menos 2 sinais entre localizador, aeroporto, número de voo e valor.
 * E-mail de mudança ou cancelamento costuma ser curto: basta 1.
 */
export function bodyDecision(text: string, tipo: MailClass = "other"): "candidate" | "skip" {
  const s = bodySignals(text);
  const n = [Boolean(s.locator), s.airports.length > 0, s.flightNumber, s.money].filter(
    Boolean,
  ).length;
  const minimo = tipo === "change" || tipo === "cancellation" ? 1 : 2;
  return n >= minimo ? "candidate" : "skip";
}

const CITA_MUDANCA =
  /altera[çc][ãa]o (de|do|no) (voo|hor[áa]rio)|mudan[çc]a de hor[áa]rio|voo alterado/i;
/** O fato, e não a regra da tarifa ("alteração de voo: taxa de…"). */
const VOO_MUDOU =
  /\bvoos?\b[^.!?\n]{0,40}(\b(foi|foram) (alterad|remarcad|reprogramad|reacomodad|adiad|antecipad)|\bmud(ou|aram)\b)/i;
const HOUVE_MUDANCA =
  /\bhouve (uma )?(altera[çc][ãa]o|mudan[çc]a)\b[^.!?\n]{0,40}(\bv[oô]o|\bhor[áa]rio|\bitiner[áa]rio)/i;

const FATO = "cancel|alter[aou]|mudan|mudou|remarc|reprogram|reacomod|adiad|antecipad|atras";
const VIAGEM = "(v[oô]o|viage|reserva|passage|trecho|hor[áa]rio|itiner[áa]rio)";
const VOO_PERTO_DO_FATO = new RegExp(
  `\\b${VIAGEM}[\\s\\S]{0,120}\\b(${FATO})|\\b(${FATO})[\\s\\S]{0,60}\\b${VIAGEM}`,
  "i",
);
/**
 * O corpo pode falar de mudança ou cancelamento do voo: precisa ser lido, mesmo com um
 * voucher junto. Na dúvida, sim: o custo é uma leitura; o erro contrário perde a notícia.
 */
export const corpoFalaDoVoo = (text: string) => VOO_PERTO_DO_FATO.test(text);

/** Tipo do e-mail, para a tela de revisão (remarcação e cancelamento viram propostas). */
export function classify(subject: string, text: string): MailClass {
  const t = `${subject}\n${text.slice(0, 3000)}`;
  // Só pelo assunto: confirmações costumam citar a "política de cancelamento" no corpo.
  if (CANCEL_WORDS.test(subject)) return "cancellation";
  if (CHANGE_WORDS.test(subject)) return "change";
  // A confirmação da compra cita no corpo as regras de alteração e remarcação da tarifa: ali
  // só conta o fato. "Novo itinerário" e "e-ticket atualizado" já são outra coisa.
  const compra =
    (CONFIRMED_WORDS.test(subject) ||
      /\b(confirma[çc][ãa]o|e-?ticket)(?![\wÀ-ÿ])/i.test(subject)) &&
    !/\bnov[oa]\b|\batualizad[oa]/i.test(subject);
  if (VOO_MUDOU.test(t) || HOUVE_MUDANCA.test(t)) return "change";
  if (!compra && (CITA_MUDANCA.test(t) || /remarca[çc][ãa]o/i.test(t))) return "change";
  if (/reembolso|cr[ée]dito|voucher/i.test(subject)) return "credit";
  if (/check-?in|cart[ãa]o de embarque/i.test(subject)) return "checkin";
  if (BOOKING_WORDS.test(t)) return "confirmation";
  return "other";
}
