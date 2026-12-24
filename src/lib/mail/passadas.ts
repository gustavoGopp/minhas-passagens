import { airportTimeZone } from "@/lib/airports";
import { DEFAULT_TZ, type BookingDraft } from "@/lib/trips/draft";
import { localDateTimeProblem, localToUtc } from "@/lib/trips/time";
import { yearWarning, type Candidate, type CandidateDecision } from "./dedupe";

/**
 * E-mails de viagens que já passaram (regra 3 da quinta entrega): ficam em "Já passaram",
 * desmarcados, e podem ser limpos sem mexer no resto da lista. Lógica pura.
 */
function jaPassou(draft: BookingDraft, primeiroEmail: string, now: string): boolean {
  if (!draft.legs.length) return false;
  // Voo de antes do próprio e-mail: o ano pode ter sido lido errado, e a viagem ainda vir.
  if (yearWarning(draft, primeiroEmail)) return false;
  return draft.legs.every(
    (l) =>
      !localDateTimeProblem(l.departure_local) &&
      Date.parse(localToUtc(l.departure_local, airportTimeZone(l.origin) ?? DEFAULT_TZ)) <
        Date.parse(now),
  );
}

/** Os ids dos e-mails cuja passagem (a juntada, quando são vários) já passou inteira. */
export function idsQueJaPassaram(
  decisions: CandidateDecision[],
  candidates: Candidate[],
  now: string,
): Set<string> {
  const doId = new Map(candidates.map((c) => [c.id, c]));
  const decisaoDe = new Map(decisions.map((d) => [d.id, d]));
  const out = new Set<string>();
  for (const d of decisions) {
    // O e-mail que entrou na linha de outro segue a linha.
    const linha = (d.coveredBy && decisaoDe.get(d.coveredBy)) || d;
    const emails = (linha.junta?.de ?? [linha.id]).flatMap((id) => doId.get(id) ?? []);
    const draft = linha.junta?.draft ?? emails[0]?.draft;
    const primeiro = emails.map((e) => e.receivedAt).sort()[0] ?? "";
    if (draft && jaPassou(draft, primeiro, now)) out.add(d.id);
  }
  return out;
}
