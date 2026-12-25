/**
 * Dois bilhetes pagos para o mesmo voo (regra 2 da quinta entrega): um deles, ou os dois,
 * só no Gmail. Quando os dois já estão no app, quem avisa é "Possível compra duplicada"
 * (src/lib/trips/rules.ts). Só avisa quando são duas compras com certeza: a agência e a
 * companhia mandam, cada uma, o seu e-mail da MESMA compra. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { diaEHora } from "@/lib/prices/detalhe";
import { airlineName, isBus } from "@/lib/trips/airlines";
import {
  DEFAULT_TZ,
  draftFromRows,
  type BookingDraft,
  type BookingRow,
  type FlightRow,
  type LegDraft,
} from "@/lib/trips/draft";
import { parseMoney } from "@/lib/trips/money";
import { emUso } from "@/lib/trips/sem-uso";
import { formatMoney } from "@/lib/trips/summary";
import { localDateTimeProblem, localToUtc } from "@/lib/trips/time";
import type { Candidate, CandidateDecision } from "./dedupe";
import { ehAvisoDeCancelamento, ehCodigoDeCompanhia } from "./juntar";
import type { MudancaDeVoo } from "./mudancas";
import { saoOutrasPessoas } from "./pessoas";

const DIA_MS = 86_400_000;
/** A companhia remarca para o mesmo dia ou para um dia perto. */
const DIAS_PERTO = 3;

interface Compra {
  draft: BookingDraft;
  /** Os e-mails por conferir; vazio quando a passagem já está no app. */
  emails: string[];
}

const maiusculas = (s: string) => s.trim().toUpperCase();
const temValor = (d: BookingDraft) => Boolean(d.amount.trim() || Number(d.miles) > 0);

/** "Decolar.com" e "DECOLAR" → "decolar". */
const vendedor = (d: BookingDraft) =>
  d.seller
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\.(com|br)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/**
 * Dois códigos em compras no site da companhia, ou dois vendedores diferentes que não são ela.
 * O pedido de um site de empresa ou de milhas também pode ter 6 letras: não vale como código.
 */
export function saoDuasCompras(a: BookingDraft, b: BookingDraft): boolean {
  if (a.channel === "airline" && b.channel === "airline")
    return (
      ehCodigoDeCompanhia(a) &&
      ehCodigoDeCompanhia(b) &&
      maiusculas(a.locator) !== maiusculas(b.locator)
    );
  if (a.channel === "airline" || b.channel === "airline") return false;
  const [va, vb] = [vendedor(a), vendedor(b)];
  return Boolean(va && vb) && !va.includes(vb) && !vb.includes(va);
}

const partida = (l: LegDraft) =>
  localDateTimeProblem(l.departure_local)
    ? NaN
    : Date.parse(localToUtc(l.departure_local, airportTimeZone(l.origin) ?? DEFAULT_TZ));

const mesmaRota = (a: LegDraft, b: LegDraft) =>
  maiusculas(a.origin) === maiusculas(b.origin) &&
  maiusculas(a.destination) === maiusculas(b.destination);
const dia = (l: LegDraft) => l.departure_local.slice(0, 10);

/**
 * O trecho tem um cancelamento ou uma mudança por conferir? Então um dos bilhetes pode já não
 * valer, e mandar cancelar o outro faria perder o único bom. O aviso da mudança vem antes.
 */
function trechoEmDuvida(decisions: CandidateDecision[], doId: Map<string, Candidate>) {
  const trechos = new Set(
    decisions
      .flatMap((d) => [...(d.mudanca?.muda ?? []), ...(d.mudanca?.sai ?? [])])
      .map((t) => t.id),
  );
  const cancelados = [...doId.values()]
    .filter((c) => c.draft.status === "cancelled" || c.classe === "cancellation")
    .map((c) => c.draft);
  // Mudança que o app não ligou a nenhuma passagem.
  const mudados = decisions.flatMap((d) => {
    const muda = (d.junta?.de ?? [d.id]).some((id) => doId.get(id)?.classe === "change");
    const draft = d.junta?.draft ?? doId.get(d.id)?.draft;
    return d.kind === "new" && muda && draft ? [draft] : [];
  });
  return (compra: BookingDraft, l: LegDraft): boolean => {
    const outro = (d: BookingDraft) =>
      maiusculas(d.airline) !== maiusculas(compra.airline) || saoOutrasPessoas(d, compra);
    return (
      Boolean(l.id && trechos.has(l.id)) ||
      cancelados.some(
        (d) => !outro(d) && d.legs.some((x) => mesmaRota(x, l) && dia(x) === dia(l)),
      ) ||
      mudados.some(
        (d) =>
          !outro(d) &&
          d.legs.some(
            (x) =>
              mesmaRota(x, l) &&
              partida(x) !== partida(l) &&
              Math.abs(Date.parse(dia(x)) - Date.parse(dia(l))) <= DIAS_PERTO * DIA_MS,
          ),
      )
    );
  };
}

function vooEmComum(a: BookingDraft, b: BookingDraft, agora: number): LegDraft | undefined {
  return a.legs.find(
    (x) => partida(x) > agora && b.legs.some((y) => mesmaRota(x, y) && partida(x) === partida(y)),
  );
}

function emPalavras(d: BookingDraft): string {
  const cents = parseMoney(d.amount);
  const pago =
    cents.ok && cents.cents
      ? formatMoney(cents.cents, d.currency || "BRL")
      : Number(d.miles) > 0
        ? `${Number(d.miles).toLocaleString("pt-BR")} milhas`
        : null;
  const quem = d.seller.trim() || airlineName(d.airline);
  return pago ? `${quem} (${pago})` : quem;
}

export function doisBilhetes(input: {
  decisions: CandidateDecision[];
  candidates: Candidate[];
  bookings: BookingRow[];
  flights: FlightRow[];
  now: string;
}): MudancaDeVoo[] {
  const agora = Date.parse(input.now);
  const doId = new Map(input.candidates.map((c) => [c.id, c]));
  const emDuvida = trechoEmDuvida(input.decisions, doId);
  const semDuvida = (draft: BookingDraft): BookingDraft => ({
    ...draft,
    legs: draft.legs.filter((l) => !emDuvida(draft, l)),
  });
  const cancelando = new Set(
    input.decisions.flatMap((d) => (d.kind === "cancel" && d.bookingId ? [d.bookingId] : [])),
  );
  const noApp = input.bookings
    .filter((b) => b.status === "active" && !cancelando.has(b.id))
    .map((b): Compra => ({
      draft: draftFromRows(
        b,
        input.flights.filter((f) => f.booking_id === b.id && emUso(f)),
      ),
      emails: [],
    }));
  const noGmail = input.decisions.flatMap((d): Compra[] => {
    const draft = d.junta?.draft ?? doId.get(d.id)?.draft;
    if (d.kind !== "new" || !draft || ehAvisoDeCancelamento(d.aviso)) return [];
    return [{ draft, emails: d.junta?.de ?? [d.id] }];
  });
  const compras = [...noApp, ...noGmail]
    .filter(({ draft }) => draft.status !== "cancelled" && !isBus(draft.airline) && temValor(draft))
    .map((c) => ({ ...c, draft: semDuvida(c.draft) }));

  const avisos = new Map<string, MudancaDeVoo>();
  compras.forEach((a, i) => {
    for (const b of compras.slice(i + 1)) {
      if (!a.emails.length && !b.emails.length) continue;
      const mesmaCompanhia = maiusculas(a.draft.airline) === maiusculas(b.draft.airline);
      if (!mesmaCompanhia || !saoDuasCompras(a.draft, b.draft)) continue;
      if (saoOutrasPessoas(a.draft, b.draft)) continue;
      const voo = vooEmComum(a.draft, b.draft, agora);
      if (!voo) continue;
      const [de, para] = [maiusculas(voo.origin), maiusculas(voo.destination)];
      const local = voo.departure_local.slice(0, 16);
      const key = `dois-bilhetes:${de}-${para}:${local}`;
      const emails = [...new Set([...(avisos.get(key)?.emails ?? []), ...a.emails, ...b.emails])];
      avisos.set(key, {
        key,
        titulo: `Dois bilhetes pagos para o mesmo voo? ${de} → ${para}`,
        texto: `Voo de ${diaEHora(local.slice(0, 10), local.slice(11))}: ${emPalavras(a.draft)} e ${emPalavras(b.draft)}. Se comprou duas vezes, veja a multa de cada um e cancele um.`,
        urgente: partida(voo) - agora <= DIA_MS,
        emails,
        fecho: "Confira os e-mails no app.",
      });
    }
  });
  return [...avisos.values()];
}
