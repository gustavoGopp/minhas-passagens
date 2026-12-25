// Issue 127: caminhos da importação que nenhum teste conferia, achados pela mutação
// (docs/piloto-mutacao.md). As tabelas aprovadas pelo dono estão em dedupe.test.ts,
// dedupe-cadastrada.test.ts e sempre-certas.test.ts e não mudaram; aqui ficam os limites
// de cada regra, com o comportamento do app de hoje.
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import {
  AVISO_EMAIL_ANTIGO,
  AVISO_MUDANCA_DE_QUAL,
  decideCandidates,
  yearWarning,
  type Candidate,
} from "./dedupe";

type Trecho = [origem: string, destino: string, partida: string];
const IDA: Trecho = ["SDU", "CGH", "2027-01-18T07:00"];
const VOLTA: Trecho = ["CGH", "SDU", "2027-01-21T19:00"];

const rascunho = (campos: Partial<BookingDraft>, trechos: Trecho[]): BookingDraft => ({
  ...emptyDraft(),
  source: "email",
  airline: "AD",
  purchased_on: "2027-01-10",
  ...campos,
  legs: trechos.map(([origin, destination, departure_local]) => ({
    airline: "AD",
    flight_number: "",
    origin,
    destination,
    departure_local,
    arrival_local: "",
    passenger: "",
  })),
});
const email = (
  campos: Partial<BookingDraft>,
  trechos: Trecho[],
  { id = "e1", em = "2027-01-10T11:00:00Z", classe = "confirmation" } = {},
): Candidate => ({ id, receivedAt: em, classe, draft: rascunho(campos, trechos) });

const passagem = (campos: Partial<BookingRow> = {}): BookingRow => ({
  id: "b1",
  locator: null,
  airline: "AD",
  seller: null,
  channel: "agency",
  amount_cents: 20000,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-29",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...campos,
});
const voo = (id: string, [origin, destination, local]: Trecho, booking_id = "b1"): FlightRow => ({
  id,
  booking_id,
  airline: "AD",
  flight_number: null,
  origin,
  destination,
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const decidir = (
  candidates: Candidate[],
  bookings: BookingRow[] = [],
  flights: FlightRow[] = [],
  alteradaEm?: Map<string, string>,
) => decideCandidates({ candidates, bookings, flights, alteradaEm });

describe("ano suspeito: os limites e a data em português", () => {
  const aviso = (dia: string) =>
    yearWarning(rascunho({}, [["SDU", "CGH", `${dia}T08:00`]]), "2026-12-20T22:00:00Z");

  it("voo da véspera do e-mail passa; dois dias antes, não", () => {
    expect(aviso("2026-12-19")).toBeNull();
    expect(aviso("2026-12-18")).toBe("O voo (18/12/2026) é anterior ao e-mail: confira o ano.");
  });

  it("até 330 dias depois passa; 331, não", () => {
    expect(aviso("2027-11-15")).toBeNull();
    expect(aviso("2027-11-16")).toBe(
      "O voo (16/11/2027) está a quase um ano do e-mail: confira o ano.",
    );
  });

  it("e-mail sem data: não há com o que comparar", () => {
    expect(yearWarning(rascunho({}, [IDA]), "")).toBeNull();
  });
});

describe("linha nova que parece uma passagem já cadastrada", () => {
  // Outro código e outro valor: não junta sozinha, e o que decide é a comparação dos voos.
  const cadastrada = (campos: Partial<BookingRow> = {}) =>
    passagem({ locator: "ABC123", channel: "airline", ...campos });
  const nova = (campos: Partial<BookingDraft> = {}, trechos: Trecho[] = [IDA]) =>
    email({ locator: "XYZ789", amount: "300,00", ...campos }, trechos);
  const decisao = (c: Candidate, b = cadastrada(), f = [voo("f1", IDA)]) => decidir([c], [b], f)[0];

  it("mesmos voos, mesma companhia, outro código → desmarcada, com o código da outra", () => {
    expect(decisao(nova())).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: "Parece a passagem já cadastrada com o código ABC123: confira antes de importar.",
    });
  });

  it.each<[string, ReturnType<typeof decisao>]>([
    ["a cadastrada está cancelada", decisao(nova(), cadastrada({ status: "cancelled" }))],
    ["é de outra companhia", decisao(nova({ airline: "G3" }))],
    [
      "a cadastrada tem um voo a mais",
      decisao(nova(), cadastrada(), [voo("f1", IDA), voo("f2", VOLTA)]),
    ],
    ["a nova tem um voo a mais", decisao(nova({}, [IDA, VOLTA]))],
  ])("%s → é outra compra, entra marcada", (_caso, d) => {
    expect(d.kind).toBe("new");
    expect(d.desmarcada).toBeUndefined();
    expect(d.aviso).toBeUndefined();
  });

  it("a nova já chega cancelada → desmarcada, sem dizer que é repetida", () => {
    const d = decisao(nova({ status: "cancelled" }));
    expect(d).toMatchObject({ kind: "new", desmarcada: true });
    expect(d.aviso ?? "").not.toContain("Parece a passagem já cadastrada");
  });
});

describe("mudança sem saber de qual passagem: só avisa quando pode ser a mesma viagem", () => {
  const mudanca = (dia: string, campos: Partial<BookingDraft> = {}, rota = ["SDU", "CGH"]) =>
    email({ locator: "TESTE1", ...campos }, [[rota[0], rota[1], `${dia}T12:55`]], {
      classe: "change",
    });
  const avisa = (c: Candidate, b = passagem()) =>
    decidir([c], [b], [voo("f1", IDA)])[0].aviso === AVISO_MUDANCA_DE_QUAL;

  it("até 3 dias antes ou depois; com 4, é passagem nova", () => {
    expect(["2027-01-15", "2027-01-21"].map((d) => avisa(mudanca(d)))).toEqual([true, true]);
    expect(["2027-01-14", "2027-01-22"].map((d) => avisa(mudanca(d)))).toEqual([false, false]);
  });

  it("outra rota, cancelamento ou passagem de outra companhia não é a mesma viagem", () => {
    expect(avisa(mudanca("2027-01-19", {}, ["CGH", "SDU"]))).toBe(false);
    expect(avisa(mudanca("2027-01-19", { status: "cancelled" }))).toBe(false);
    expect(avisa(mudanca("2027-01-19"), passagem({ airline: "G3" }))).toBe(false);
  });

  it("e-mail do dia da compra ainda pode ser dela; o da véspera, não", () => {
    const comprada = (dia: string) => passagem({ purchased_on: dia });
    expect(avisa(mudanca("2027-01-19"), comprada("2027-01-10"))).toBe(true);
    expect(avisa(mudanca("2027-01-19"), comprada("2027-01-11"))).toBe(false);
  });

  it("basta uma das passagens cadastradas poder ser a mesma viagem", () => {
    const [d] = decidir(
      [mudanca("2027-01-19")],
      [passagem(), passagem({ id: "b2", airline: "G3" })],
      [voo("f1", IDA), voo("f2", ["SDU", "CGH", "2027-01-18T15:00"], "b2")],
    );
    expect(d.aviso).toBe(AVISO_MUDANCA_DE_QUAL);
  });
});

describe("e-mail mais antigo que a última mudança da passagem", () => {
  const comCodigo = passagem({ locator: "ABC123" });
  const remarcacao = (em: string) =>
    email({ locator: "ABC123" }, [["SDU", "CGH", "2027-01-18T09:00"]], { em });
  const mexidaEm = new Map([["b1", "2027-01-10T11:00:00Z"]]);

  it("do mesmo instante em diante vale; um segundo antes, pede conferência", () => {
    const flights = [voo("f1", IDA)];
    const [igual] = decidir([remarcacao("2027-01-10T11:00:00Z")], [comCodigo], flights, mexidaEm);
    expect(igual).toMatchObject({ kind: "update" });
    expect(igual.desmarcada).toBeUndefined();
    const [antes] = decidir([remarcacao("2027-01-10T10:59:59Z")], [comCodigo], flights, mexidaEm);
    expect(antes).toMatchObject({ kind: "update", desmarcada: true, aviso: AVISO_EMAIL_ANTIGO });
  });

  it("e-mail que não muda nada continua só 'Já cadastrada'", () => {
    const [d] = decidir(
      [email({ locator: "ABC123" }, [IDA], { em: "2027-01-01T10:00:00Z" })],
      [comCodigo],
      [voo("f1", IDA)],
      mexidaEm,
    );
    expect(d).toEqual({ id: "e1", kind: "duplicate", bookingId: null, coveredBy: "b1" });
  });
});

describe("mudança com código e a passagem sem código no app: o valor pago separa as compras", () => {
  const compra = (campos: Partial<BookingDraft>) =>
    email({ locator: "TESTE1", ...campos }, [IDA], { id: "e0", em: "2027-01-09T10:00:00Z" });
  const mudanca = email({ locator: "TESTE1" }, [["SDU", "CGH", "2027-01-18T12:55"]], {
    classe: "change",
  });
  // A passagem do app custou R$ 200,00 e tem o mesmo voo da compra.
  const linha = (campos: Partial<BookingDraft>, b: Partial<BookingRow> = {}) =>
    decidir([compra(campos), mudanca], [passagem(b)], [voo("f1", IDA)])[1];

  it("mesmo voo por outro valor é outra compra: a mudança não é ligada", () => {
    expect(linha({ amount: "300,00" })).toMatchObject({
      kind: "new",
      aviso: AVISO_MUDANCA_DE_QUAL,
    });
  });

  it("mesmo valor, ou um dos dois sem valor, continua sendo a mesma", () => {
    expect(linha({ amount: " 200,00 " })).toMatchObject({ kind: "update", bookingId: "b1" });
    expect(linha({})).toMatchObject({ kind: "update", bookingId: "b1" });
    expect(linha({ amount: "300,00" }, { amount_cents: null })).toMatchObject({
      kind: "update",
      bookingId: "b1",
    });
  });
});

describe("cancelamento da passagem inteira", () => {
  it("código com espaço ou em minúsculas é o mesmo código: vem marcado", () => {
    const [d] = decidir(
      [email({ locator: " abc123 ", status: "cancelled" }, [IDA], { classe: "cancellation" })],
      [passagem({ locator: "ABC123 " })],
      [voo("f1", IDA)],
    );
    expect(d).toMatchObject({ kind: "cancel", bookingId: "b1" });
    expect(d.desmarcada).toBeUndefined();
  });
});

it("nenhum e-mail fica sem resposta, na ordem em que entraram", () => {
  const ids = ["c", "a", "b"];
  const emails = ids.map((id, i) =>
    email({ locator: `COD00${i}` }, [["SDU", "CGH", `2027-02-0${i + 1}T07:00`]], { id }),
  );
  expect(decidir(emails).map((d) => d.id)).toEqual(ids);
});
