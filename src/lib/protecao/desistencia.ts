/**
 * "As 24 horas para desistir" (tabela aprovada pelo dono em 24/12/2026): quais e-mails são
 * de uma compra recente e até quando dá para desistir dela sem custo. Regra: Resolução 400
 * da ANAC, art. 11: 24 horas depois do comprovante, em compra feita 7 dias ou mais antes do
 * embarque. Só o que tem e-mail de compra tem prazo. Lógica pura.
 */
import { diffDays, weekday } from "@/lib/holidays/dates";
import type { CandidateDecision } from "@/lib/mail/dedupe";
import { saoDuasCompras } from "@/lib/mail/dois-bilhetes";
import type { EmailPendente } from "@/lib/mail/mudancas";
import { saoOutrasPessoas } from "@/lib/mail/pessoas";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import { airlineName, isBus } from "@/lib/trips/airlines";
import {
  DEFAULT_TZ,
  draftFromRows,
  type BookingDraft,
  type BookingRow,
  type FlightRow,
} from "@/lib/trips/draft";
import { localDateTimeProblem, utcToLocal } from "@/lib/trips/time";

const HORAS_24 = 86_400_000;
const DIAS_ANTES = 7;

/** Uma compra com e-mail: por conferir em Importar (`bookingId` null) ou já no app. */
export interface Compra {
  /** O primeiro e-mail dela: continua o mesmo depois de importar. */
  chave: string;
  recebidoEm: string;
  bookingId: string | null;
  draft: BookingDraft;
  /** Os e-mails ainda por conferir. */
  emails: string[];
}

/** Um e-mail já importado para uma passagem do app. */
export interface EmailDaPassagem {
  id: string;
  bookingId: string;
  receivedAt: string;
  classe: string | null;
  /** A data da compra que o e-mail diz. */
  compradaEm: string;
}

interface EmailLido {
  id: string;
  recebidoEm: string;
  classe: string | null;
  compradaEm: string;
}

const diaNoBrasil = (iso: string) => utcToLocal(iso, DEFAULT_TZ).slice(0, 10);

/**
 * A compra é do dia do e-mail. Um dia depois também vale: sem a data no texto, o app guarda a
 * do e-mail, em UTC. Um dia antes, não: as 24 horas podem já ter acabado.
 */
const mesmoDia = (compradaEm: string, recebidoEm: string) =>
  [0, 1].includes(diffDays(diaNoBrasil(recebidoEm), compradaEm));

/**
 * O e-mail que abriu a compra: o mais antigo de todos. Se o mais antigo que o app viu é um
 * lembrete, uma mudança ou fala de uma compra de outro dia, a hora do comprovante não é
 * conhecida.
 */
function comprovante(emails: EmailLido[]): EmailLido | null {
  const [primeiro] = [...emails].sort(
    (a, b) => Date.parse(a.recebidoEm) - Date.parse(b.recebidoEm),
  );
  if (!primeiro || primeiro.classe !== "confirmation") return null;
  if (Number.isNaN(Date.parse(primeiro.recebidoEm))) return null;
  if (primeiro.compradaEm && !mesmoDia(primeiro.compradaEm, primeiro.recebidoEm)) return null;
  return primeiro;
}

/** A agência e a companhia mandam, cada uma, o seu e-mail da mesma compra. */
function mesmaCompra(a: BookingDraft, b: BookingDraft): boolean {
  const voos = (d: BookingDraft) =>
    d.legs
      .map((l) => `${l.origin}|${l.destination}|${l.departure_local.slice(0, 16)}`)
      .sort()
      .join(" ");
  return (
    a.airline === b.airline &&
    voos(a) === voos(b) &&
    !saoDuasCompras(a, b) &&
    !saoOutrasPessoas(a, b)
  );
}

export function comprasDoGmail(input: {
  decisions: CandidateDecision[];
  candidates: EmailPendente[];
  importados: EmailDaPassagem[];
  bookings: BookingRow[];
  flights: FlightRow[];
}): Compra[] {
  const doId = new Map(input.candidates.map((c) => [c.id, c]));
  const idsDe = (d: CandidateDecision) => [...new Set([d.id, ...(d.junta?.de ?? [])])];
  const lido = (id: string): EmailLido[] => {
    const c = doId.get(id);
    if (!c) return [];
    return [
      {
        id,
        recebidoEm: c.receivedAt,
        classe: c.classe,
        compradaEm: c.draft.purchased_on,
      },
    ];
  };

  const noApp = input.bookings
    .filter((b) => b.status === "active" && !isBus(b.airline))
    .flatMap((b): Compra[] => {
      const pendentes = input.decisions
        .filter((d) => d.bookingId === b.id || d.coveredBy === b.id)
        .flatMap(idsDe);
      const primeiro = comprovante([
        ...input.importados
          .filter((i) => i.bookingId === b.id)
          .map((i) => ({
            id: i.id,
            recebidoEm: i.receivedAt,
            classe: i.classe,
            compradaEm: i.compradaEm,
          })),
        ...pendentes.flatMap(lido),
      ]);
      // Outra confirmação de uma compra antiga não abre prazo novo: vale a data da passagem.
      if (!primeiro || !b.purchased_on || !mesmoDia(b.purchased_on, primeiro.recebidoEm)) return [];
      const trechos = input.flights.filter((f) => f.booking_id === b.id);
      return [
        {
          chave: primeiro.id,
          recebidoEm: primeiro.recebidoEm,
          bookingId: b.id,
          draft: draftFromRows(b, trechos),
          emails: pendentes,
        },
      ];
    });

  const novas = input.decisions
    // Linha desmarcada é dúvida do app: pode ser a mudança de uma passagem já cadastrada.
    .filter((d) => d.kind === "new" && !d.desmarcada)
    .flatMap((d): Compra[] => {
      const draft = d.junta?.draft ?? doId.get(d.id)?.draft;
      if (!draft || draft.status === "cancelled" || isBus(draft.airline)) return [];
      const cobertos = input.decisions.filter((x) => x.coveredBy === d.id).flatMap(idsDe);
      const emails = [...new Set([...idsDe(d), ...cobertos])];
      const primeiro = comprovante(emails.flatMap(lido));
      if (!primeiro) return [];
      return [
        {
          chave: primeiro.id,
          recebidoEm: primeiro.recebidoEm,
          bookingId: null,
          draft,
          emails,
        },
      ];
    })
    .sort((a, b) => Date.parse(a.recebidoEm) - Date.parse(b.recebidoEm));

  // Em ordem de chegada: a que repete uma anterior entra nela, com a hora da primeira.
  const compras: Compra[] = [...noApp];
  for (const c of novas) {
    const igual = compras.find((x) => mesmaCompra(x.draft, c.draft));
    if (!igual) {
      compras.push(c);
      continue;
    }
    igual.emails = [...new Set([...igual.emails, ...c.emails])];
    if (Date.parse(c.recebidoEm) < Date.parse(igual.recebidoEm)) {
      igual.recebidoEm = c.recebidoEm;
      igual.chave = c.chave;
    }
  }
  return compras;
}

export interface Prazo {
  /** Instante em que as 24 horas acabam. */
  ate: string;
  /** Comprada exatamente 7 dias antes: a companhia pode contar de outro jeito. */
  noLimite: boolean;
}

/** Até quando dá para desistir sem custo; null quando a regra não vale ou o prazo acabou. */
export function prazoParaDesistir(
  c: Pick<Compra, "recebidoEm" | "draft">,
  now: string,
): Prazo | null {
  if (isBus(c.draft.airline)) return null;
  const partidas = c.draft.legs.map((l) => l.departure_local);
  if (!partidas.length || partidas.some((p) => localDateTimeProblem(p) !== null)) return null;
  const embarque = [...partidas].sort()[0].slice(0, 10);
  const dias = diffDays(diaNoBrasil(c.recebidoEm), embarque);
  const ate = Date.parse(c.recebidoEm) + HORAS_24;
  if (dias < DIAS_ANTES || !(ate > Date.parse(now))) return null;
  return { ate: new Date(ate).toISOString(), noLimite: dias === DIAS_ANTES };
}

/** "14h07"; hora cheia, "19h". */
export const horaCurta = (hhmm: string) =>
  `${Number(hhmm.slice(0, 2))}h${hhmm.slice(3, 5) === "00" ? "" : hhmm.slice(3, 5)}`;

/** Quem recebe o pedido, quando não é a companhia. */
function aQuemPedir(d: BookingDraft): string | null {
  const seller = d.seller.trim();
  const daCompanhia =
    !seller || seller.toLowerCase().includes(airlineName(d.airline).toLowerCase());
  if (d.channel === "airline") return null;
  const quem = daCompanhia ? "" : ` (${seller})`;
  return d.channel === "miles"
    ? `Peça ao programa de milhas${quem} e confirme antes se as milhas e as taxas voltam.`
    : `Peça a quem vendeu${quem}, não à companhia, e confirme antes se a taxa de serviço também volta.`;
}

/** "Dá para desistir desta sem custo até sexta, 14h07.", com o que conferir antes. */
export function textoDoPrazo(p: Prazo, d: BookingDraft): string {
  const local = utcToLocal(p.ate, DEFAULT_TZ);
  const dia = WEEKDAYS_PT[weekday(local.slice(0, 10))].toLowerCase();
  return [
    `Dá para desistir desta sem custo até ${dia}, ${horaCurta(local.slice(11, 16))}.`,
    p.noLimite ? "Está no limite dos 7 dias: confirme antes de cancelar." : null,
    aQuemPedir(d),
  ]
    .filter(Boolean)
    .join(" ");
}
