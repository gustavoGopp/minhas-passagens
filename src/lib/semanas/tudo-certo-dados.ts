/** Do que o app já sabe para a entrada da frase do Início (tudo-certo.ts). Lógica pura. */
import type { Candidate, CandidateDecision } from "@/lib/mail/dedupe";
import { ehAvisoDeCancelamento } from "@/lib/mail/juntar";
import { mudancaDoVoo, TELA_DE_IMPORTAR, type MudancaDeVoo } from "@/lib/mail/mudancas";
import { diaDaPartida } from "@/lib/prices/resolvidas";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { activeFlights, type AlertType, type TripAlert } from "@/lib/trips/rules";
import type { EntradaDaFrase } from "./tudo-certo";

/** Só o que ameaça a viagem. O resto (check-in, crédito, valor) não tira o "Tudo certo". */
const MOTIVO: Partial<Record<AlertType, (a: TripAlert) => string>> = {
  duplicate: () => "Parece haver mais de uma compra para o mesmo dia.",
  conflict: () => "Os horários de duas viagens se cruzam.",
  tight_connection: (a) => `${a.title}. ${a.detail}`,
  repeated_leg: (a) => `${a.title}. Cancele a que não for usar.`,
  bus_and_flight: () => "Você tem ônibus e voo nesse dia. Cancele o que não for usar.",
};

export function problemasDasViagens(input: {
  alerts: TripAlert[];
  mudancas: MudancaDeVoo[];
  flights: FlightRow[];
  bookings: Pick<BookingRow, "id" | "status">[];
  now: string;
}): EntradaDaFrase["problemas"] {
  const agora = Date.parse(input.now);
  const doId = new Map(input.flights.map((f) => [f.id, f]));
  const futuro = (f: FlightRow) => Date.parse(f.departs_at) > agora;

  const dosEmails = activeFlights(input.flights, new Map(input.bookings.map((b) => [b.id, b])))
    .filter(futuro)
    .flatMap((f, _, ativos) => {
      const motivo = mudancaDoVoo(input.mudancas, f, ativos);
      return motivo ? [{ dia: diaDaPartida(f), motivo, href: TELA_DE_IMPORTAR }] : [];
    });
  // O voo destes pode estar só no Gmail: o dia vem da chave montada em `doisBilhetes`.
  const emDobro = input.mudancas.flatMap(({ key }) => {
    const dia = /^dois-bilhetes:[^:]*:(\d{4}-\d{2}-\d{2})T/.exec(key)?.[1];
    const motivo = "Parece haver dois bilhetes pagos para o mesmo voo.";
    return dia ? [{ dia, motivo, href: TELA_DE_IMPORTAR }] : [];
  });
  const dasViagens = input.alerts.flatMap((a) => {
    const motivo = MOTIVO[a.type]?.(a);
    const [f] = a.flightIds
      .flatMap((id) => doId.get(id) ?? [])
      .filter(futuro)
      .sort((x, y) => x.departs_at.localeCompare(y.departs_at));
    if (!motivo || !f) return [];
    const href = a.type === "duplicate" ? "/app/conferir" : `/app/passagens/${f.booking_id}`;
    return [{ dia: diaDaPartida(f), motivo, href }];
  });
  return [...dosEmails, ...emDobro, ...dasViagens];
}

/**
 * Os trechos comprados que esperam a confirmação em Importar, pela mesma decisão daquela
 * tela: a passagem nova e o trecho novo de uma já cadastrada. Lembrete, cancelamento e
 * compra com cancelamento por conferir não contam.
 */
export function achadosNoEmail(
  candidatos: Candidate[],
  decisoes: CandidateDecision[],
): EntradaDaFrase["achados"] {
  const doId = new Map(candidatos.map((c) => [c.id, c.draft]));
  const achados = decisoes.flatMap((d) => {
    if (d.kind === "update")
      return (d.mudanca?.entra ?? []).map((t) => {
        const [de, para] = t.rota.split(" → ");
        return { de, para, dia: t.depois.slice(0, 10) };
      });
    const draft = d.junta?.draft ?? doId.get(d.id);
    if (d.kind !== "new" || !draft || draft.status !== "active") return [];
    if (ehAvisoDeCancelamento(d.aviso)) return [];
    return draft.legs.map((l) => ({
      de: l.origin,
      para: l.destination,
      dia: l.departure_local.slice(0, 10),
    }));
  });
  return achados.filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.dia));
}

/**
 * Até quando o app garante que leu tudo: a última leitura que deu certo ou, se há e-mail
 * esperando na fila desde antes, a hora em que ele entrou. Assim uma fila parada também
 * derruba o "Tudo certo".
 */
export function lidoAte(ultimaBoa: string | null, naFilaDesde: string | null): string | null {
  if (!ultimaBoa || !naFilaDesde) return ultimaBoa;
  return Date.parse(naFilaDesde) < Date.parse(ultimaBoa) ? naFilaDesde : ultimaBoa;
}
