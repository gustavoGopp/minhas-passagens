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
import { mesmasCidades } from "@/lib/prices/resolvidas";
import { AVISO_CANCELA_OUTRO_TRECHO, type Candidate, type CandidateDecision } from "./dedupe";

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
  /** Fim do aviso que sai por e-mail e no celular; sem ele, o da mudança de horário. */
  fecho?: string;
}

const fuso = (f: FlightRow) => airportTimeZone(f.origin) ?? DEFAULT_TZ;
const emPalavras = (local: string) => diaEHora(local.slice(0, 10), local.slice(11, 16));
const rota = (f: FlightRow) => `${f.origin} → ${f.destination}`;
const saiEm24h = (partidas: number[], agora: number) =>
  partidas.some((p) => p > agora && p - agora <= DIA_MS);

/** Um e-mail pendente, com o que o assunto diz que ele é (mail_messages.class). */
export type EmailPendente = Candidate & { classe: string | null };

/** Um e-mail já importado: a passagem, quando chegou e as rotas que cita. */
export interface EmailImportado {
  bookingId: string;
  receivedAt: string;
  rotas: string[];
}

type Trechos = { rota: string; antes: string; depois: string };

/** Horário trocado, ou aeroporto trocado no mesmo dia (CGH → SDU vira CGH → GIG). */
function trocas(d: CandidateDecision, voos: FlightRow[]): { f: FlightRow; troca: Trechos }[] {
  const doId = new Map(voos.map((f) => [f.id, f]));
  const horario = (d.mudanca?.muda ?? []).flatMap((m) => {
    const f = doId.get(m.id);
    return f ? [{ f, troca: m }] : [];
  });
  const aeroporto = (d.mudanca?.entra ?? []).flatMap((e) => {
    const [origin, destination] = e.rota.split(" → ");
    const f = voos.find((v) => {
      const antes = utcToLocal(v.departs_at, fuso(v));
      return (
        rota(v) !== e.rota &&
        antes.slice(0, 10) === e.depois.slice(0, 10) &&
        mesmasCidades(v, { origin, destination })
      );
    });
    if (!f) return [];
    return [{ f, troca: { ...e, antes: utcToLocal(f.departs_at, fuso(f)) } }];
  });
  return [...horario, ...aeroporto];
}

function daDecisao(d: CandidateDecision, voos: FlightRow[], agora: number): MudancaDeVoo[] {
  const emails = d.junta?.de ?? [d.id];
  const trocados = trocas(d, voos);
  const mudou = trocados.flatMap(({ f, troca }): MudancaDeVoo[] => {
    const partidas = [Date.parse(f.departs_at), Date.parse(localToUtc(troca.depois, fuso(f)))];
    if (partidas.every((p) => p <= agora)) return [];
    const outraRota = troca.rota !== rota(f);
    const [de, para] = outraRota ? [`, ${rota(f)}`, `, ${troca.rota}`] : ["", ""];
    return [
      {
        key: `voo-mudou:${f.id}:${outraRota ? `${troca.rota}:` : ""}${troca.depois}`,
        titulo: `Seu voo mudou${d.desmarcada || outraRota ? "?" : ":"} ${troca.rota}`,
        texto: `Antes: ${emPalavras(troca.antes)}${de}. Depois: ${emPalavras(troca.depois)}${para}.`,
        urgente: saiEm24h(partidas, agora),
        emails,
      },
    ];
  });

  // O cancelamento não bate com nenhum trecho da passagem: não dá para dizer qual voo é.
  if (d.aviso?.includes(AVISO_CANCELA_OUTRO_TRECHO)) {
    const partidas = voos.map((f) => Date.parse(f.departs_at)).filter((p) => p > agora);
    if (!partidas.length) return mudou;
    return [
      ...mudou,
      {
        key: `cancelamento-a-conferir:${d.bookingId}:${emails.join(":")}`,
        titulo: "Cancelamento a conferir",
        texto: `Um e-mail de cancelamento tem o código ${d.junta?.draft.locator ?? "da passagem"}, mas cita outro trecho.`,
        urgente: saiEm24h(partidas, agora),
        emails,
      },
    ];
  }

  // Duas pessoas no mesmo voo são dois trechos cadastrados e uma linha só no e-mail.
  const mesmoVoo = (a: FlightRow, b: FlightRow) =>
    rota(a) === rota(b) && Date.parse(a.departs_at) === Date.parse(b.departs_at);
  const saem = new Set(d.mudanca?.sai.map((s) => s.id));
  const cancelados = voos
    .filter((f) => d.kind === "cancel" || saem.has(f.id))
    .filter((f) => !trocados.some((t) => mesmoVoo(t.f, f)))
    .filter((f, i, lista) => lista.findIndex((x) => mesmoVoo(x, f)) === i);
  const pelaFrente = cancelados.filter((f) => Date.parse(f.departs_at) > agora);
  if (!pelaFrente.length) return mudou;
  return [
    ...mudou,
    {
      // Com os que já saíram: a ida decolar não faz o aviso da volta sair de novo.
      key: `voo-cancelado:${cancelados.map((f) => f.id).join(":")}`,
      titulo: `Voo cancelado pela companhia? ${pelaFrente.map(rota).join(" e ")}`,
      texto: `Um e-mail fala do cancelamento de: ${pelaFrente
        .map((f) => emPalavras(utcToLocal(f.departs_at, fuso(f))))
        .join("; ")}.`,
      urgente: saiEm24h(
        pelaFrente.map((f) => Date.parse(f.departs_at)),
        agora,
      ),
      emails,
    },
  ];
}

/**
 * O e-mail que traz a mudança ainda vale? Vale se chegou depois da última mexida na passagem,
 * ou se o próprio assunto fala em mudança ou cancelamento: marcar o check-in também mexe na
 * passagem, e não quer dizer que a pessoa viu o e-mail. Uma confirmação de compra velha, de
 * antes de a pessoa corrigir o horário, não vale; nem um aviso mais velho que o e-mail que
 * ela já importou para a mesma passagem.
 */
function aindaVale(
  d: CandidateDecision,
  emails: EmailPendente[],
  mudadaEm: number,
  importados: EmailImportado[],
): boolean {
  const depois = new Set([
    ...(d.mudanca?.muda ?? []).map((m) => m.depois),
    ...(d.mudanca?.entra ?? []).map((e) => e.depois),
  ]);
  const cancela = d.kind === "cancel" || Boolean(d.mudanca?.sai.length);
  return emails.some((e) => {
    const recebido = Date.parse(e.receivedAt);
    // Um e-mail mais novo já importado só responde pelos trechos que ele cita.
    const respondida = (rota: string) =>
      importados.some((i) => Date.parse(i.receivedAt) > recebido && i.rotas.includes(rota));
    const traz = e.draft.legs.some(
      (l) =>
        ((cancela && e.draft.status === "cancelled") ||
          depois.has(l.departure_local.slice(0, 16))) &&
        !respondida(`${l.origin} → ${l.destination}`),
    );
    const avisaMudanca = e.classe === "change" || e.classe === "cancellation";
    return traz && (avisaMudanca || !(recebido < mudadaEm));
  });
}

export function mudancasDeVoo(input: {
  decisions: CandidateDecision[];
  candidates: EmailPendente[];
  bookings: Pick<BookingRow, "id" | "status">[];
  flights: FlightRow[];
  /** Última mexida em cada passagem (dela ou de um trecho), por id. */
  alteradaEm: Map<string, string>;
  /** Os e-mails que a pessoa já importou. */
  importados: EmailImportado[];
  now: string;
}): MudancaDeVoo[] {
  const ativas = new Set(input.bookings.filter((b) => b.status === "active").map((b) => b.id));
  const doId = new Map(input.candidates.map((c) => [c.id, c]));
  return input.decisions.flatMap((d) => {
    if (d.kind !== "update" && d.kind !== "cancel") return [];
    if (!d.bookingId || !ativas.has(d.bookingId)) return [];
    const emails = (d.junta?.de ?? [d.id]).flatMap((id) => doId.get(id) ?? []);
    const mudadaEm = Date.parse(input.alteradaEm.get(d.bookingId) ?? "");
    const importados = input.importados.filter((i) => i.bookingId === d.bookingId);
    if (!aindaVale(d, emails, mudadaEm, importados)) return [];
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

/**
 * O que um e-mail por conferir diz deste voo, em uma frase, para a tela do dia do voo; null
 * quando nada. O voo é achado pela chave montada em `daDecisao`; duas pessoas no mesmo voo
 * são dois trechos, e a mudança de horário de um vale para o outro.
 */
export function mudancaDoVoo(
  mudancas: MudancaDeVoo[],
  voo: FlightRow,
  todos: FlightRow[],
): string | null {
  const juntos = todos.filter(
    (f) => rota(f) === rota(voo) && Date.parse(f.departs_at) === Date.parse(voo.departs_at),
  );
  const mudaram = new Set([voo.id, ...juntos.map((f) => f.id)]);
  // O cancelamento é da passagem: cancelar a compra em dobro não mexe na outra.
  const cancelados = new Set([
    voo.id,
    ...juntos.filter((f) => f.booking_id === voo.booking_id).map((f) => f.id),
  ]);
  const partes = mudancas.map((m) => m.key.split(":"));
  if (
    partes.some(([tipo, ...ids]) => tipo === "voo-cancelado" && ids.some((i) => cancelados.has(i)))
  )
    return "Este voo pode ter sido cancelado.";
  if (partes.some(([tipo, id]) => tipo === "voo-mudou" && mudaram.has(id)))
    return "Este horário pode ter mudado.";
  if (partes.some(([tipo, id]) => tipo === "cancelamento-a-conferir" && id === voo.booking_id))
    return "Um e-mail fala em cancelamento desta passagem.";
  return null;
}

export function eventoDaMudanca(m: MudancaDeVoo): NotifyEvent {
  return {
    key: m.key,
    title: m.titulo,
    body: `${m.texto} ${m.fecho ?? "Confira o e-mail e confirme no app: até lá, o app segue com o horário antigo."}`,
    path: TELA_DE_IMPORTAR,
    urgent: m.urgente,
  };
}
