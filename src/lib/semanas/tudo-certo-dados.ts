/** Do que o app já sabe para a entrada da frase do Início (tudo-certo.ts). Lógica pura. */
import type { Candidate, CandidateDecision } from "@/lib/mail/dedupe";
import { ehAvisoDeCancelamento } from "@/lib/mail/juntar";
import { mudancaDoVoo, TELA_DE_IMPORTAR, type MudancaDeVoo } from "@/lib/mail/mudancas";
import { cidadeDe, diaDaPartida } from "@/lib/prices/resolvidas";
import { addDays } from "@/lib/holidays/dates";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { activeFlights, type AlertType, type TripAlert } from "@/lib/trips/rules";
import type { Semana } from "./semanas";
import type { EntradaDaFrase, JaDisse } from "./tudo-certo";

/** Só o que ameaça a viagem. O resto (check-in, crédito, valor) não tira o "Tudo certo". */
const MOTIVO: Partial<Record<AlertType, (a: TripAlert) => string>> = {
  duplicate: () => "Parece haver mais de uma compra para o mesmo dia.",
  conflict: () => "Os horários de duas viagens se cruzam.",
  tight_connection: (a) => `${a.title}. ${a.detail}`,
  repeated_leg: (a) => `${a.title}. Cancele a que não for usar.`,
  bus_and_flight: () => "Você tem ônibus e voo nesse dia. Cancele o que não for usar.",
};

/** `pendencias` junta estes numa linha por dia. */
const DO_DIA = new Set<AlertType>(["duplicate", "conflict", "bus_and_flight"]);

/** As linhas de "Precisa de você" que a frase do Início ainda não disse. */
export function semRepetir<L extends { key: string }>(
  linhas: L[],
  alerts: TripAlert[],
  flights: Pick<FlightRow, "id" | "origin">[],
  { problema, trechos }: JaDisse,
): L[] {
  const cidadeDaSaida = (id: string) => cidadeDe(flights.find((f) => f.id === id)?.origin ?? "");
  const faltas = alerts
    .filter(({ type, flightIds: [antes, depois] }) =>
      trechos.some(
        (t) =>
          t.depoisDe === antes &&
          // O trecho que leva a outra cidade é outro: esse a frase não disse.
          (type === "missing_return" ||
            (type === "missing_leg" && cidadeDaSaida(depois) === t.para)),
      ),
    )
    .map((a) => a.key);
  return linhas.filter((l) => l.key !== problema && !faltas.includes(l.key));
}

/** Sem voo depois, a volta que falta é a dos dias logo após a ida. */
const DIAS_DA_VOLTA = 7;

/** Os alertas, menos os trechos que faltam e já estão em Viagens, com data e preço. */
export function semOsDaRotina(
  alerts: TripAlert[],
  flights: Pick<FlightRow, "id" | "origin" | "destination" | "departs_at">[],
  semanas: Semana[],
): TripAlert[] {
  const doId = new Map(flights.map((f) => [f.id, f]));
  const faltas = semanas
    .flatMap((s) => [s.ida, s.volta])
    .flatMap((p) => (p?.tipo === "falta" ? [p] : []));
  return alerts.filter((a) => {
    if (a.type !== "missing_leg" && a.type !== "missing_return") return true;
    const [antes, depois] = a.flightIds.map((id) => doId.get(id));
    if (!antes) return true;
    const desde = diaDaPartida(antes);
    const ate = depois ? diaDaPartida(depois) : addDays(desde, DIAS_DA_VOLTA);
    const de = cidadeDe(antes.destination);
    // Volta não comprada: o caminho contrário do voo de ida.
    const para = cidadeDe(depois?.origin ?? antes.origin);
    return !faltas.some(
      ({ trecho, datas }) =>
        trecho.de === de && trecho.para === para && datas.some((d) => d >= desde && d <= ate),
    );
  });
}

/** A linha de mudança que deu o motivo de `mudancaDoVoo` (cancelado vem antes de mudou). */
function daMudanca(mudancas: MudancaDeVoo[], f: FlightRow, motivo: string) {
  const deste = mudancas.filter(({ key }) =>
    key.split(":").some((id) => id === f.id || id === f.booking_id),
  );
  const tipo = /cancelado/.test(motivo)
    ? "voo-cancelado:"
    : /hor[áa]rio/.test(motivo)
      ? "voo-mudou:"
      : "cancelamento-a-conferir:";
  return deste.find(({ key }) => key.startsWith(tipo));
}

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
      if (!motivo) return [];
      const m = daMudanca(input.mudancas, f, motivo);
      // A linha com o direito da pessoa e o pedido pronto diz mais que a frase: fica na lista.
      const temMais = Boolean(m?.direito || m?.ajuda || m?.path);
      return [
        {
          dia: diaDaPartida(f),
          // Horário novo: o antes e o depois junto.
          motivo: m?.key.startsWith("voo-mudou:") && !temMais ? `${motivo} ${m.texto}` : motivo,
          href: TELA_DE_IMPORTAR,
          chave: temMais ? "" : (m?.key ?? ""),
        },
      ];
    });
  // O voo destes pode estar só no Gmail: o dia vem da chave montada em `doisBilhetes`.
  const emDobro = input.mudancas.flatMap(({ key }) => {
    const dia = /^dois-bilhetes:[^:]*:(\d{4}-\d{2}-\d{2})T/.exec(key)?.[1];
    const motivo = "Parece haver dois bilhetes pagos para o mesmo voo.";
    return dia ? [{ dia, motivo, href: TELA_DE_IMPORTAR, chave: key }] : [];
  });
  // Compra repetida antes de horário que se cruza, no mesmo dia: a linha é uma só.
  const repetidas = input.alerts.filter((a) => a.type === "duplicate");
  const outros = input.alerts.filter((a) => a.type !== "duplicate");
  const dasViagens = [...repetidas, ...outros].flatMap((a) => {
    const motivo = MOTIVO[a.type]?.(a);
    const [f] = a.flightIds
      .flatMap((id) => doId.get(id) ?? [])
      .filter(futuro)
      .sort((x, y) => x.departs_at.localeCompare(y.departs_at));
    if (!motivo || !f) return [];
    const href = a.type === "duplicate" ? "/app/conferir" : `/app/passagens/${f.booking_id}`;
    const dia = diaDaPartida(f);
    return [{ dia, motivo, href, chave: DO_DIA.has(a.type) ? `dia:${dia}` : a.key }];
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
