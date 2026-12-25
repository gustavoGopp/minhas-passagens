import { z } from "zod";
import { airportTimeZone, findAirport, isKnownAirport } from "@/lib/airports";
import type { ExtractedBooking } from "@/lib/extract/schema";
import { isBus } from "./airlines";
import { currencyCode, parseMoney } from "./money";
import { existsInZone, isRealDate, localDateTimeProblem, localToUtc, utcToLocal } from "./time";

/** Estado do formulário de passagem (strings, como digitado). */
export interface LegDraft {
  /** Id do trecho já salvo (edição); trechos novos não têm. */
  id?: string;
  airline: string;
  flight_number: string;
  origin: string;
  destination: string;
  /** Só ônibus: ponto de embarque e de desembarque (ex.: "Barra Funda"). */
  origin_place?: string;
  destination_place?: string;
  departure_local: string;
  arrival_local: string;
  passenger: string;
}

export interface BookingDraft {
  id?: string;
  locator: string;
  airline: string;
  seller: string;
  channel: "airline" | "agency" | "miles" | "corporate";
  amount: string;
  /** Moeda do valor (código ISO de 3 letras). Só BRL entra nas somas de gastos. */
  currency?: string;
  miles: string;
  taxes: string;
  purchased_on: string;
  tag: "personal" | "work";
  status: "active" | "cancelled" | "rebooked";
  source: "manual" | "text" | "image" | "email";
  notes: string;
  /**
   * "Conferi os horários": exigido quando algum aeroporto não está nas listas
   * do app. Nesse caso os horários valem como horário de Brasília.
   */
  confirm_unknown_airports?: boolean;
  legs: LegDraft[];
}

/**
 * Rascunho guardado em coluna JSON (import_candidates.draft). Foi gravado pelo
 * próprio servidor a partir de um BookingDraft; quem vai salvá-lo como passagem
 * valida antes com draftSchema ou savedDraftSchema. Único ponto de conversão.
 */
export function rascunhoGuardado(json: unknown): BookingDraft {
  return json as BookingDraft;
}

export const DEFAULT_TZ = "America/Sao_Paulo";

export function emptyLeg(airline = "AD"): LegDraft {
  return {
    airline,
    flight_number: "",
    origin: "",
    destination: "",
    departure_local: "",
    arrival_local: "",
    passenger: "",
  };
}

/** Dia de hoje ("YYYY-MM-DD") em Brasília. Em UTC, depois das 21h já seria amanhã. */
export function todayInBrazil(nowIso = new Date().toISOString()): string {
  return utcToLocal(nowIso, DEFAULT_TZ).slice(0, 10);
}

export function emptyDraft(nowIso?: string): BookingDraft {
  return {
    locator: "",
    airline: "AD",
    seller: "",
    channel: "airline",
    amount: "",
    currency: "BRL",
    miles: "",
    taxes: "",
    purchased_on: todayInBrazil(nowIso),
    tag: "personal",
    status: "active",
    source: "manual",
    notes: "",
    legs: [emptyLeg()],
  };
}

const money = (n: number | null) => (n == null ? "" : n.toFixed(2).replace(".", ","));

export function draftFromExtraction(
  b: ExtractedBooking,
  source: "text" | "image" | "email",
  /** Sem data de compra no texto: usa esta (a data do e-mail), nunca "hoje" para histórico. */
  fallbackPurchasedOn?: string,
): BookingDraft {
  // Milhas sem valor em dinheiro é compra com milhas, mesmo que a leitura diga
  // "site" ou "agência": senão a tela mostra "Não informado" e esconde as milhas.
  const channel = (b.miles ?? 0) > 0 && b.total_amount == null ? "miles" : b.channel;
  // Taxas só existem na compra com milhas (tabela do dono de 16/12, issue 116): na
  // compra em dinheiro o total já as inclui; na de milhas, sem taxas, o total é o que
  // se pagou em dinheiro.
  const taxes = channel === "miles" ? (b.taxes_amount ?? b.total_amount) : null;
  return {
    locator: b.locator ?? "",
    airline: b.airline_code,
    seller: b.seller ?? "",
    channel,
    amount: money(b.total_amount),
    currency: currencyCode(b.currency),
    miles: b.miles == null ? "" : String(Math.round(b.miles)),
    taxes: money(taxes),
    purchased_on: b.purchased_on ?? fallbackPurchasedOn ?? todayInBrazil(),
    tag: "personal",
    status: b.status === "cancelled" ? "cancelled" : "active",
    source,
    notes: "",
    legs: b.flights.map((f) => ({
      airline: f.airline_code,
      flight_number: f.flight_number ?? "",
      origin: f.origin_iata.toUpperCase(),
      destination: f.destination_iata.toUpperCase(),
      departure_local: f.departure_local,
      arrival_local: f.arrival_local ?? "",
      passenger: f.passenger ?? "",
    })),
  };
}

export interface BookingRow {
  id: string;
  locator: string | null;
  airline: string;
  seller: string | null;
  channel: BookingDraft["channel"];
  amount_cents: number | null;
  currency: string;
  miles: number | null;
  taxes_cents: number | null;
  purchased_on: string | null;
  tag: BookingDraft["tag"];
  status: BookingDraft["status"];
  source: BookingDraft["source"];
  notes: string | null;
}

export interface FlightRow {
  id: string;
  booking_id: string;
  airline: string;
  flight_number: string | null;
  origin: string;
  destination: string;
  departs_at: string;
  arrives_at: string | null;
  passenger: string | null;
  checkin_done: boolean;
  /** Só ônibus: ponto de embarque e de desembarque. */
  origin_place?: string | null;
  destination_place?: string | null;
  ignore_missing_leg?: boolean;
  /** "Volto por outro meio": silencia o aviso de volta não comprada depois deste voo. */
  ignore_missing_return?: boolean;
  /** "Comprei, mas não vou usar" (./sem-uso.ts); vazio: vai usar. */
  sem_uso?: "nao_viajo" | "outro_jeito" | null;
}

export function draftFromRows(b: BookingRow, flights: FlightRow[]): BookingDraft {
  const cents = (c: number | null) => (c == null ? "" : money(c / 100));
  return {
    id: b.id,
    locator: b.locator ?? "",
    airline: b.airline,
    seller: b.seller ?? "",
    channel: b.channel,
    amount: cents(b.amount_cents),
    currency: currencyCode(b.currency),
    miles: b.miles == null ? "" : String(b.miles),
    // Milhas com o valor só em "Valor pago" abrem com Taxas vazia: o valor fica
    // guardado, fora da soma, até o dono preencher (decisão do dono em 17/12).
    taxes: cents(b.taxes_cents),
    purchased_on: b.purchased_on ?? "",
    tag: b.tag,
    status: b.status,
    source: b.source,
    notes: b.notes ?? "",
    legs: [...flights]
      .sort((x, y) => x.departs_at.localeCompare(y.departs_at))
      .map((f) => ({
        id: f.id,
        airline: f.airline,
        flight_number: f.flight_number ?? "",
        origin: f.origin,
        destination: f.destination,
        origin_place: f.origin_place ?? "",
        destination_place: f.destination_place ?? "",
        departure_local: utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ),
        arrival_local: f.arrives_at
          ? utcToLocal(f.arrives_at, airportTimeZone(f.destination) ?? DEFAULT_TZ)
          : "",
        passenger: f.passenger ?? "",
      })),
  };
}

const iata = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "Use o código de 3 letras do aeroporto (ex.: SDU)");

const LOCAL_MESSAGES = { data: "Esta data não existe", hora: "Hora inválida" } as const;

/** Horário local que existe de verdade (não só no formato). */
const localField = (formatMessage: string, optional = false) =>
  z.string().superRefine((v, ctx) => {
    if (optional && v === "") return;
    const problem = localDateTimeProblem(v);
    if (problem) {
      ctx.addIssue({
        code: "custom",
        message: problem === "formato" ? formatMessage : LOCAL_MESSAGES[problem],
      });
    }
  });

const tzOf = (iata: string) => airportTimeZone(iata) ?? DEFAULT_TZ;

const legSchema = z.object({
  id: z.uuid().optional(),
  airline: z.string().trim().min(1).max(10),
  flight_number: z.string().trim().max(10),
  origin: iata,
  destination: iata,
  origin_place: z.string().trim().max(80, "Ponto de embarque: até 80 letras").default(""),
  destination_place: z.string().trim().max(80, "Ponto de desembarque: até 80 letras").default(""),
  departure_local: localField("Informe data e hora de partida"),
  arrival_local: localField("Hora de chegada inválida", true),
  passenger: z.string().trim().max(120),
});

const moneyField = z.string().superRefine((v, ctx) => {
  const r = parseMoney(v);
  if (!r.ok) ctx.addIssue({ code: "custom", message: r.message });
});
/** Centavos de um valor já validado pelo schema (vazio = sem valor). */
const centsOf = (v: string) => {
  const r = parseMoney(v);
  return r.ok ? r.cents : null;
};

const draftFields = z.object({
  id: z.uuid().optional(),
  locator: z.string().trim().max(20),
  airline: z.string().trim().min(1).max(10),
  seller: z.string().trim().max(80),
  channel: z.enum(["airline", "agency", "miles", "corporate"]),
  amount: moneyField,
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "Escolha a moeda do valor")
    .default("BRL"),
  miles: z.string().regex(/^\d*$/, "Milhas: só números"),
  taxes: moneyField,
  purchased_on: z.string().refine((v) => v === "" || isRealDate(v), "Data da compra inválida"),
  tag: z.enum(["personal", "work"]),
  status: z.enum(["active", "cancelled", "rebooked"]),
  source: z.enum(["manual", "text", "image", "email"]),
  notes: z.string().max(2000),
  confirm_unknown_airports: z.boolean().optional(),
  legs: z.array(legSchema).min(1, "Inclua pelo menos um trecho"),
});

/**
 * Rascunho de passagem válido: os campos de draftFields e a coerência de cada
 * trecho (origem diferente do destino; chegada depois da partida, comparadas
 * no fuso de cada aeroporto).
 */
export const draftSchema = draftFields.superRefine((d, ctx) => {
  // O tipo vale para a passagem inteira: ou todos os trechos são de ônibus, ou nenhum.
  if (d.legs.some((l) => isBus(l.airline) !== isBus(d.airline))) {
    ctx.addIssue({
      code: "custom",
      path: ["airline"],
      message: "Ônibus e voo ficam em passagens separadas. Cadastre uma passagem para cada.",
    });
    return;
  }
  const unknown = unknownAirports(d);
  if (unknown.length && !d.confirm_unknown_airports) {
    const codes = unknown.join(", ");
    ctx.addIssue({
      code: "custom",
      path: ["confirm_unknown_airports"],
      message: `Não conheço o aeroporto ${codes}. Informe os horários de ${codes} no horário de Brasília e marque “Conferi os horários”.`,
    });
    return;
  }
  d.legs.forEach((l, i) => {
    // Horário com formato, data ou hora errados já foi apontado no campo.
    if (localDateTimeProblem(l.departure_local)) return;
    if (l.arrival_local && localDateTimeProblem(l.arrival_local)) return;
    if (l.origin === l.destination) {
      ctx.addIssue({
        code: "custom",
        path: ["legs", i, "destination"],
        message: "Origem e destino são o mesmo aeroporto",
      });
      return;
    }
    const missing = (field: "departure_local" | "arrival_local") =>
      ctx.addIssue({
        code: "custom",
        path: ["legs", i, field],
        message: "Esta hora não existe nesse aeroporto (mudança de horário de verão)",
      });
    if (!existsInZone(l.departure_local, tzOf(l.origin))) return missing("departure_local");
    if (!l.arrival_local) return;
    if (!existsInZone(l.arrival_local, tzOf(l.destination))) return missing("arrival_local");
    const departs = Date.parse(localToUtc(l.departure_local, tzOf(l.origin)));
    const arrives = Date.parse(localToUtc(l.arrival_local, tzOf(l.destination)));
    if (arrives <= departs) {
      ctx.addIssue({
        code: "custom",
        path: ["legs", i, "arrival_local"],
        message: "A chegada está antes da partida",
      });
    }
  });
});

/**
 * Para regravar uma passagem que já está no banco (trocar o ano, restaurar uma
 * apagada): confere os campos, mas não aplica as regras de coerência, que só
 * valem para o que o dono digita ou importa agora.
 */
export const savedDraftSchema = draftFields;

/** Aeroportos do rascunho cujo fuso o app não conhece (sem repetição, na ordem em que aparecem). */
export function unknownAirports(d: { legs: Pick<LegDraft, "origin" | "destination">[] }): string[] {
  const codes = d.legs.flatMap((l) => [l.origin, l.destination]).map((c) => c.trim().toUpperCase());
  return [...new Set(codes)].filter((c) => /^[A-Z]{3}$/.test(c) && !isKnownAirport(c));
}

/**
 * Compra com data depois do primeiro voo. O formulário recusa; a importação em
 * lote deixa passar e a tela "Conferir passagens" resolve com um clique (quase
 * sempre é o ano do voo que foi lido errado no e-mail).
 */
export function purchaseAfterFlight(d: Pick<BookingDraft, "purchased_on" | "legs">): boolean {
  if (!d.purchased_on) return false;
  const first = d.legs
    .map((l) => l.departure_local.slice(0, 10))
    .filter(Boolean)
    .sort()[0];
  return Boolean(first) && d.purchased_on > first;
}

/** Converte o rascunho validado nas linhas do banco (horários locais → UTC pelo fuso do aeroporto). */
export function rowsFromDraft(d: z.infer<typeof draftSchema>) {
  const booking = {
    locator: d.locator || null,
    airline: d.airline,
    seller: d.seller || null,
    channel: d.channel,
    // O campo escondido no formulário é gravado vazio quando o visível tem valor
    // (issue 116): milhas guardam as taxas; dinheiro guarda o valor pago. Com o
    // visível vazio, o escondido fica como está: não entra na soma, mas não some
    // sem aviso (revisão do PR 164).
    amount_cents: d.channel === "miles" && d.taxes ? null : centsOf(d.amount),
    currency: d.currency,
    miles: d.miles ? Number(d.miles) : null,
    taxes_cents: d.channel !== "miles" && d.amount ? null : centsOf(d.taxes),
    purchased_on: d.purchased_on || null,
    tag: d.tag,
    status: d.status,
    source: d.source,
    notes: d.notes || null,
  };
  const flights = d.legs.map((l) => ({
    id: l.id,
    airline: l.airline,
    flight_number: l.flight_number || null,
    origin: l.origin,
    destination: l.destination,
    origin_place: isBus(l.airline) ? l.origin_place || null : null,
    destination_place: isBus(l.airline) ? l.destination_place || null : null,
    departs_at: localToUtc(l.departure_local, tzOf(l.origin)),
    arrives_at: l.arrival_local ? localToUtc(l.arrival_local, tzOf(l.destination)) : null,
    passenger: l.passenger || null,
  }));
  return { booking, flights };
}

type FlightRowInput = ReturnType<typeof rowsFromDraft>["flights"][number];
/** Os pontos de ônibus são opcionais: quem não os informa não mexe neles. */
type FlightInput = Omit<FlightRowInput, "origin_place" | "destination_place"> &
  Partial<Pick<FlightRowInput, "origin_place" | "destination_place">>;
type FlightFields = Omit<FlightInput, "id">;

export interface LegPlan {
  update: {
    id: string;
    fields: FlightFields & { checkin_done?: false; ignore_missing_leg?: false };
  }[];
  insert: (FlightFields & Pick<FlightRow, "sem_uso">)[];
  remove: string[];
}

type Lugar = Pick<FlightRow, "origin" | "departs_at"> & Partial<Pick<FlightRow, "destination">>;
/**
 * A companhia trocou só o aeroporto (CGH → SDU vira CGH → GIG no mesmo dia): é a mesma viagem
 * com um trecho novo, e o "não vou usar" vale para ele também.
 */
function marcaDoTrocado(
  antes: (Lugar & Pick<FlightRow, "sem_uso">)[],
  novo: Lugar,
): FlightRow["sem_uso"] {
  const viagem = (f: Lugar) => {
    const cidades = [f.origin, f.destination ?? ""].map((x) => findAirport(x)?.city ?? x);
    const fuso = airportTimeZone(f.origin) ?? DEFAULT_TZ;
    return [...cidades, utcToLocal(f.departs_at, fuso).slice(0, 10)].join();
  };
  const iguais = antes.filter((f) => viagem(f) === viagem(novo));
  return iguais.every((f) => f.sem_uso) ? iguais[0]?.sem_uso : undefined;
}

/**
 * Edição de passagem sem recriar trechos: mantém o id (e os avisos já enviados)
 * de cada trecho que continua no formulário, preserva "check-in feito" e
 * "cheguei por outro meio", e só os zera quando o voo muda (remarcação).
 * Ids desconhecidos viram trechos novos.
 */
export function planLegChanges(
  existing: (Pick<FlightRow, "id" | "departs_at" | "flight_number" | "origin"> &
    Partial<Pick<FlightRow, "destination" | "sem_uso">>)[],
  next: FlightInput[],
): LegPlan {
  const byId = new Map(existing.map((f) => [f.id, f]));
  const kept = new Set<string>();
  const plan: LegPlan = { update: [], insert: [], remove: [] };
  for (const { id, ...fields } of next) {
    const old = id ? byId.get(id) : undefined;
    if (!old || kept.has(old.id)) {
      const sem_uso = marcaDoTrocado(existing, fields);
      plan.insert.push(sem_uso ? { ...fields, sem_uso } : fields);
      continue;
    }
    kept.add(old.id);
    const sameTime = Date.parse(old.departs_at) === Date.parse(fields.departs_at);
    const moved =
      !sameTime ||
      (old.flight_number ?? null) !== fields.flight_number ||
      old.origin !== fields.origin;
    plan.update.push({
      id: old.id,
      fields: {
        ...fields,
        ...(moved ? { checkin_done: false } : {}),
        ...(old.origin !== fields.origin ? { ignore_missing_leg: false } : {}),
      },
    });
  }
  plan.remove = existing.filter((f) => !kept.has(f.id)).map((f) => f.id);
  return plan;
}
