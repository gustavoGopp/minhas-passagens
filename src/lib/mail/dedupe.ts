import { airportTimeZone } from "@/lib/airports";
import { DEFAULT_TZ, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { agrupar, type Junta } from "./juntar";

/**
 * Deduplicação da importação (pura): compara cada passagem extraída com o que já
 * existe e com as outras extraídas. Chave: localizador + trechos (origem, destino,
 * dia local). Mesmo localizador com outros horários = atualização (remarcação).
 * Vários e-mails da mesma passagem são juntados antes (juntar.ts).
 */

export type CandidateKind = "new" | "update" | "duplicate" | "cancel";

export interface Candidate {
  id: string;
  receivedAt: string;
  draft: BookingDraft;
}

export interface CandidateDecision {
  id: string;
  kind: CandidateKind;
  /** Passagem existente a atualizar ou cancelar. */
  bookingId: string | null;
  /** Para duplicadas: o que já cobre esta (passagem existente ou outro candidato). */
  coveredBy: string | null;
  /** Vários e-mails da mesma passagem: a passagem juntada, que é a que se importa. */
  junta?: Junta;
  /** Vem desmarcada na tela, para o dono decidir. */
  desmarcada?: true;
  /** Por que conferir uma linha que não foi juntada a nenhuma outra. */
  aviso?: string;
}

export const AVISO_PARECE_A_DA_AGENCIA =
  "Parece a mesma passagem da agência: confira antes de importar.";

/**
 * Decisão do dono de 04/12: a agência e a companhia mandam, cada uma, um e-mail COM valor
 * dos mesmos voos (todos os trechos iguais em rota, dia e hora). O app não junta nem
 * deixa as duas marcadas: a da agência (o que foi pago) fica como veio; a outra vem
 * desmarcada, com aviso. Nada se junta nem se duplica sem o dono escolher.
 */
function marcarRepetidaDaAgencia(candidates: Candidate[], out: Map<string, CandidateDecision>) {
  const novas = candidates.flatMap((c) => {
    const d = out.get(c.id);
    const draft = d?.junta?.draft ?? c.draft;
    const pago = Boolean(draft.amount.trim() || draft.miles.trim());
    return d?.kind === "new" && pago && draft.status !== "cancelled" ? [{ d, draft }] : [];
  });
  for (const agencia of novas.filter((n) => n.draft.channel === "agency"))
    for (const outra of novas)
      if (
        outra.draft.channel !== "agency" &&
        outra.draft.airline.trim().toUpperCase() === agencia.draft.airline.trim().toUpperCase() &&
        timedDraft(outra.draft) === timedDraft(agencia.draft)
      )
        out.set(outra.d.id, { ...outra.d, desmarcada: true, aviso: AVISO_PARECE_A_DA_AGENCIA });
}

const legKey = (origin: string, destination: string, localDeparture: string) =>
  `${origin.trim().toUpperCase()}-${destination.trim().toUpperCase()}-${localDeparture.slice(0, 10)}`;

const draftLegs = (d: BookingDraft) =>
  d.legs.map((l) => legKey(l.origin, l.destination, l.departure_local)).sort();

const rowLegs = (flights: FlightRow[]) =>
  flights
    .map((f) =>
      legKey(
        f.origin,
        f.destination,
        utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ),
      ),
    )
    .sort();

const sameTimes = (d: BookingDraft, flights: FlightRow[]) => {
  const a = d.legs
    .map(
      (l) =>
        `${legKey(l.origin, l.destination, l.departure_local)}T${l.departure_local.slice(11, 16)}`,
    )
    .sort();
  const b = flights
    .map((f) => {
      const local = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
      return `${legKey(f.origin, f.destination, local)}T${local.slice(11, 16)}`;
    })
    .sort();
  return a.join("|") === b.join("|");
};

/** Trechos com horário (rota + data e hora local): igual = mesmo voo, mesmo com outro código. */
const timedDraft = (d: BookingDraft) =>
  d.legs
    .map(
      (l) =>
        `${legKey(l.origin, l.destination, l.departure_local)}T${l.departure_local.slice(11, 16)}`,
    )
    .sort()
    .join("|");
const timedRows = (flights: FlightRow[]) =>
  flights
    .map((f) => {
      const local = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
      return `${legKey(f.origin, f.destination, local)}T${local.slice(11, 16)}`;
    })
    .sort()
    .join("|");

/**
 * Ano suspeito: voo antes do e-mail (mais de 1 dia) ou mais de 330 dias depois.
 * A extração pode errar o ano quando o e-mail não o traz; a tela pede para conferir.
 */
export function yearWarning(d: BookingDraft, receivedAt: string): string | null {
  const received = receivedAt.slice(0, 10);
  if (!received) return null;
  for (const l of d.legs) {
    const day = l.departure_local.slice(0, 10);
    const diff = (Date.parse(day) - Date.parse(received)) / 86_400_000;
    if (diff < -1)
      return `O voo (${day.split("-").reverse().join("/")}) é anterior ao e-mail: confira o ano.`;
    if (diff > 330)
      return `O voo (${day.split("-").reverse().join("/")}) está a quase um ano do e-mail: confira o ano.`;
  }
  return null;
}

export function decideCandidates(input: {
  candidates: Candidate[];
  bookings: BookingRow[];
  flights: FlightRow[];
}): CandidateDecision[] {
  const flightsBy = new Map<string, FlightRow[]>();
  for (const f of input.flights)
    flightsBy.set(f.booking_id, [...(flightsBy.get(f.booking_id) ?? []), f]);
  const byLocator = new Map<string, BookingRow>();
  for (const b of input.bookings) if (b.locator) byLocator.set(b.locator.trim().toUpperCase(), b);
  const existingLegSets = input.bookings
    .filter((b) => b.status !== "cancelled")
    .map((b) => ({
      id: b.id,
      legs: rowLegs(flightsBy.get(b.id) ?? []).join("|"),
      timed: timedRows(flightsBy.get(b.id) ?? []),
    }));

  // Vários e-mails da mesma passagem viram um grupo (juntar.ts): o mais novo representa
  // o grupo, com a passagem já juntada; os outros são "já cadastrada" por ele.
  const out = new Map<string, CandidateDecision>();
  for (const g of agrupar(input.candidates)) {
    const c = g.membros[g.membros.length - 1];
    for (const m of g.membros.slice(0, -1))
      out.set(m.id, { id: m.id, kind: "duplicate", bookingId: null, coveredBy: c.id });
    const draft = g.junta?.draft ?? c.draft;
    const loc = draft.locator.trim().toUpperCase();
    const legs = draftLegs(draft).join("|");
    const timed = timedDraft(draft);
    const decide = (kind: CandidateKind, bookingId: string | null, coveredBy: string | null) =>
      out.set(c.id, {
        id: c.id,
        kind,
        bookingId,
        coveredBy,
        ...(g.junta ? { junta: g.junta } : {}),
        // Passagem nova que já chega cancelada, ou com um trecho cancelado: o dono decide.
        ...(kind === "new" && (draft.status === "cancelled" || g.junta?.parcial)
          ? { desmarcada: true }
          : {}),
      });

    const codigos = g.membros.map((m) => m.draft.locator.trim().toUpperCase()).filter(Boolean);
    const existing = [loc, ...codigos].map((k) => byLocator.get(k)).find(Boolean);
    if (existing) {
      if (draft.status === "cancelled") {
        decide(existing.status === "cancelled" ? "duplicate" : "cancel", existing.id, existing.id);
      } else if (sameTimes(draft, flightsBy.get(existing.id) ?? [])) {
        decide("duplicate", null, existing.id);
      } else {
        decide("update", existing.id, null);
      }
      continue;
    }
    const sameTimed =
      draft.status !== "cancelled" && existingLegSets.find((e) => e.timed === timed);
    if (sameTimed) {
      decide("duplicate", null, sameTimed.id);
      continue;
    }
    const sameLegs = !loc && existingLegSets.find((e) => e.legs === legs);
    if (sameLegs) {
      decide("duplicate", null, sameLegs.id);
      continue;
    }
    decide("new", null, null);
  }
  marcarRepetidaDaAgencia(input.candidates, out);
  return input.candidates.map((c) => out.get(c.id)!);
}
