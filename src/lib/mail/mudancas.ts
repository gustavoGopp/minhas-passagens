/**
 * O que os e-mails ainda não conferidos dizem dos voos já cadastrados (tabela da quarta
 * entrega, parte 2): horário mudado ou voo cancelado. Só avisa: quem aplica é a pessoa, em
 * Importar do Gmail. Lógica pura, em cima do que `decideCandidates` decidiu.
 */
import { airportTimeZone } from "@/lib/airports";
import type { NotifyEvent } from "@/lib/notify/events";
import { diaEHora } from "@/lib/prices/detalhe";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { localToUtc, utcToLocal } from "@/lib/trips/time";
import { AVISO_EMAIL_ANTIGO, type CandidateDecision } from "./dedupe";

const DIA_MS = 86_400_000;
export const TELA_DE_IMPORTAR = "/app/passagens/importar";

export interface MudancaDeVoo {
  /** Uma por mudança: o mesmo e-mail reenviado não avisa de novo. */
  key: string;
  titulo: string;
  texto: string;
  /** O voo sai nas próximas 24 horas: avisa mesmo de madrugada, como o check-in. */
  urgente: boolean;
  /** Os e-mails (candidatos) que dizem isto. */
  emails: string[];
}

const fuso = (f: FlightRow) => airportTimeZone(f.origin) ?? DEFAULT_TZ;
const emPalavras = (local: string) => diaEHora(local.slice(0, 10), local.slice(11, 16));
const rota = (f: FlightRow) => `${f.origin} → ${f.destination}`;
const saiEm24h = (partidas: number[], agora: number) =>
  partidas.some((p) => p > agora && p - agora <= DIA_MS);

function daDecisao(d: CandidateDecision, voos: FlightRow[], agora: number): MudancaDeVoo[] {
  const emails = d.junta?.de ?? [d.id];
  const doId = new Map(voos.map((f) => [f.id, f]));
  const mudou = (d.mudanca?.muda ?? []).flatMap((m): MudancaDeVoo[] => {
    const f = doId.get(m.id);
    if (!f) return [];
    const partidas = [Date.parse(f.departs_at), Date.parse(localToUtc(m.depois, fuso(f)))];
    if (partidas.every((p) => p <= agora)) return [];
    return [
      {
        key: `voo-mudou:${f.id}:${m.depois}`,
        titulo: `Seu voo mudou${d.desmarcada ? "?" : ":"} ${m.rota}`,
        texto: `Antes: ${emPalavras(m.antes)}. Depois: ${emPalavras(m.depois)}.`,
        urgente: saiEm24h(partidas, agora),
        emails,
      },
    ];
  });

  const saem = new Set(d.mudanca?.sai.map((s) => s.id));
  const cancelados = voos.filter(
    (f) => Date.parse(f.departs_at) > agora && (d.kind === "cancel" || saem.has(f.id)),
  );
  if (!cancelados.length) return mudou;
  const partidas = cancelados.map((f) => Date.parse(f.departs_at));
  return [
    ...mudou,
    {
      key: `voo-cancelado:${cancelados.map((f) => f.id).join(":")}`,
      titulo: `Voo cancelado pela companhia? ${cancelados.map(rota).join(" e ")}`,
      texto: `Um e-mail fala do cancelamento de: ${cancelados
        .map((f) => emPalavras(utcToLocal(f.departs_at, fuso(f))))
        .join("; ")}.`,
      urgente: saiEm24h(partidas, agora),
      emails,
    },
  ];
}

export function mudancasDeVoo(input: {
  decisions: CandidateDecision[];
  bookings: Pick<BookingRow, "id" | "status">[];
  flights: FlightRow[];
  now: string;
}): MudancaDeVoo[] {
  const ativas = new Set(input.bookings.filter((b) => b.status === "active").map((b) => b.id));
  return input.decisions.flatMap((d) => {
    if (d.kind !== "update" && d.kind !== "cancel") return [];
    // E-mail mais antigo que a última mudança: a pessoa já mexeu na passagem depois dele.
    if (!d.bookingId || !ativas.has(d.bookingId) || d.aviso?.includes(AVISO_EMAIL_ANTIGO))
      return [];
    const voos = input.flights
      .filter((f) => f.booking_id === d.bookingId)
      .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
    return daDecisao(d, voos, Date.parse(input.now));
  });
}

/**
 * Os achados que entram no aviso "Passagens novas no Gmail": o que não é repetido de nada e
 * não virou aviso de mudança. Lembrete de passagem já cadastrada não é passagem nova.
 */
export function novasParaAvisar(
  decisions: CandidateDecision[],
  mudancas: MudancaDeVoo[],
): string[] {
  const jaDitos = new Set(mudancas.flatMap((m) => m.emails));
  return decisions
    .filter((d) => (d.kind !== "duplicate" || d.desmarcada) && !jaDitos.has(d.id))
    .map((d) => d.id);
}

export function eventoDaMudanca(m: MudancaDeVoo): NotifyEvent {
  return {
    key: m.key,
    title: m.titulo,
    body: `${m.texto} Confira o e-mail e confirme no app: até lá, o app segue com o horário antigo.`,
    path: TELA_DE_IMPORTAR,
    urgent: m.urgente,
  };
}
