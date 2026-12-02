import { describe, expect, it } from "vitest";
import type { BookingRow, FlightRow } from "./draft";
import { pendencias, quandoSai } from "./pendencias";
import { computeAlerts, type CreditRow } from "./rules";

// Hoje é terça, 01/12/2026, 09:00 em Brasília. Exemplos tirados do Início aprovado (A3).
const now = "2026-12-01T12:00:00.000Z";

const b = (id: string, o: Partial<BookingRow> = {}): BookingRow => ({
  id,
  locator: id,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 45000,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-01",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...o,
});
const f = (
  id: string,
  booking: string,
  origin: string,
  destination: string,
  departs: string,
): FlightRow => ({
  id,
  booking_id: booking,
  airline: "G3",
  flight_number: null,
  origin,
  destination,
  departs_at: departs,
  arrives_at: new Date(Date.parse(departs) + 65 * 60_000).toISOString(),
  passenger: null,
  checkin_done: false,
});
const credito = (o: Partial<CreditRow> = {}): CreditRow => ({
  id: "c1",
  booking_id: null,
  kind: "credit",
  provider: "Gol",
  amount_cents: 30000,
  remaining_cents: null,
  currency: "BRL",
  issued_on: "2026-10-01",
  expires_on: "2026-12-20",
  notes: null,
  ...o,
});

function linhas(input: {
  bookings: BookingRow[];
  flights: FlightRow[];
  credits?: CreditRow[];
  homeCity?: string;
  proximoId?: string | null;
  alvos?: { id: string; nome: string; cents: number }[];
}) {
  const alerts = computeAlerts({ ...input, now, homeCity: input.homeCity ?? null });
  return pendencias({
    alerts,
    flights: input.flights,
    credits: input.credits ?? [],
    proximoId: input.proximoId ?? null,
    alvos: input.alvos ?? [],
  });
}

describe("Precisa de você", () => {
  it("compra repetida e conflito no mesmo dia viram uma linha só", () => {
    const r = linhas({
      bookings: [b("b1"), b("b2")],
      flights: [
        f("f1", "b1", "SDU", "CGH", "2026-12-21T10:00:00.000Z"),
        f("f2", "b2", "SDU", "CGH", "2026-12-21T10:00:00.000Z"),
      ],
    });
    expect(r).toEqual([
      {
        key: "dia:2026-12-21",
        tipo: "problema",
        texto: "2 reservas em seg 21/12",
        acao: "Conferir",
        href: "/app/conferir",
      },
    ]);
  });

  it("conflito de horário sem compra repetida aponta para a passagem", () => {
    const r = linhas({
      bookings: [b("b1"), b("b2")],
      flights: [
        f("f1", "b1", "SDU", "CGH", "2026-12-18T10:00:00.000Z"),
        f("f2", "b2", "GIG", "GRU", "2026-12-18T10:30:00.000Z"),
      ],
    });
    expect(r.filter((x) => x.tipo === "problema")).toEqual([
      {
        key: "dia:2026-12-18",
        tipo: "problema",
        texto: "Horários se cruzam em sex 18/12",
        acao: "Ver",
        href: "/app/passagens/b1",
      },
    ]);
  });

  it("voo antes da data da compra pede para conferir a data", () => {
    const r = linhas({
      bookings: [b("b1", { purchased_on: "2026-12-15" })],
      flights: [f("f1", "b1", "SDU", "CGH", "2026-12-10T10:00:00.000Z")],
    });
    expect(r).toEqual([
      {
        key: "data",
        tipo: "problema",
        texto: "Confira a data de SDU → CGH",
        acao: "Conferir",
        href: "/app/conferir",
      },
    ]);
  });

  it("várias datas a conferir viram uma linha com a contagem", () => {
    const r = linhas({
      bookings: [b("b1", { purchased_on: "2026-12-15" }), b("b2", { purchased_on: "2026-12-15" })],
      flights: [
        f("f1", "b1", "SDU", "CGH", "2026-12-08T10:00:00.000Z"),
        f("f2", "b2", "CGH", "SDU", "2026-12-10T10:00:00.000Z"),
      ],
    });
    expect(r.map((x) => x.texto)).toEqual(["Confira a data de 2 passagens"]);
  });

  it("trecho faltando: adicionar, ou dizer que chegou por outro meio", () => {
    const r = linhas({
      bookings: [b("b1"), b("b2")],
      flights: [
        f("f1", "b1", "SDU", "CGH", "2026-12-10T10:00:00.000Z"),
        f("f2", "b2", "GIG", "SSA", "2026-12-12T10:00:00.000Z"),
      ],
    });
    expect(r).toEqual([
      {
        key: "missing:f1:f2",
        tipo: "problema",
        texto: "Falta trecho CGH → GIG",
        acao: "Adicionar trecho",
        href: "/app/passagens/nova?de=CGH&para=GIG",
        outroMeio: { qual: "trecho", flightId: "f2", rotulo: "Cheguei por outro meio" },
      },
    ]);
  });

  it("volta não comprada: adicionar, ou dizer que volta por outro meio", () => {
    const r = linhas({
      bookings: [b("b1")],
      flights: [f("f1", "b1", "SDU", "SSA", "2026-12-12T10:00:00.000Z")],
      homeCity: "Rio de Janeiro",
    });
    expect(r).toEqual([
      {
        key: "return:f1",
        tipo: "problema",
        texto: "Falta a volta para Rio de Janeiro",
        acao: "Adicionar trecho",
        href: "/app/passagens/nova?de=SSA&para=SDU",
        outroMeio: { qual: "volta", flightId: "f1", rotulo: "Volto por outro meio" },
      },
    ]);
  });

  it("crédito vencendo mostra empresa, valor que sobra e validade", () => {
    const r = linhas({ bookings: [], flights: [], credits: [credito()] });
    expect(r).toEqual([
      {
        key: "credit:c1",
        tipo: "prazo",
        texto: "Crédito Gol de R$\u00a0300,00 vence 20/12",
        acao: "Ver",
        href: "/app/creditos",
      },
    ]);
    const outro = linhas({
      bookings: [],
      flights: [],
      credits: [credito({ provider: null, remaining_cents: 12000, currency: "USD" })],
    });
    expect(outro[0].texto).toBe("Crédito de USD 120,00 vence 20/12");
  });

  it("check-in do próximo voo não repete; o de outro voo aparece", () => {
    const bookings = [b("b1"), b("b2")];
    const flights = [
      f("f1", "b1", "SDU", "CGH", "2026-12-02T10:00:00.000Z"),
      f("f2", "b2", "CGH", "SDU", "2026-12-02T21:00:00.000Z"),
    ];
    const r = linhas({ bookings, flights, proximoId: "f1" });
    expect(r).toEqual([
      {
        key: "checkin:f2",
        tipo: "prazo",
        texto: "Check-in aberto: CGH → SDU, qua 02/12",
        acao: "Ver",
        href: "/app/passagens/b2",
      },
    ]);
  });

  it("preço no alvo vem por último, com o preço no lugar da ação", () => {
    const r = linhas({
      bookings: [],
      flights: [],
      credits: [credito()],
      alvos: [{ id: "m1", nome: "Ponte aérea RJ → SP", cents: 23900 }],
    });
    expect(r.map((x) => [x.tipo, x.texto, x.acao, x.href])).toEqual([
      ["prazo", "Crédito Gol de R$\u00a0300,00 vence 20/12", "Ver", "/app/creditos"],
      ["boa", "Preço no alvo: Ponte aérea RJ → SP", "R$\u00a0239,00", "/app/monitor/m1"],
    ]);
  });

  it("nada pendente: lista vazia", () => {
    expect(linhas({ bookings: [], flights: [] })).toEqual([]);
  });
});

describe("quando sai o próximo voo", () => {
  it("hoje e amanhã dizem a palavra e o dia", () => {
    expect(quandoSai({ origin: "SDU", departs_at: "2026-12-01T22:00:00.000Z" }, now)).toEqual({
      quando: "Hoje, terça 01/12",
      falta: null,
    });
    expect(quandoSai({ origin: "SDU", departs_at: "2026-12-02T10:00:00.000Z" }, now)).toEqual({
      quando: "Amanhã, quarta 02/12",
      falta: null,
    });
  });

  it("mais longe: a data em destaque e quantos dias faltam", () => {
    expect(quandoSai({ origin: "SDU", departs_at: "2026-12-07T09:00:00.000Z" }, now)).toEqual({
      quando: "segunda 07/12",
      falta: "Daqui a 6 dias",
    });
  });

  it("conta os dias no horário local do aeroporto", () => {
    // 02:00 UTC de 03/12 é 23:00 de 02/12 em Brasília: amanhã, não depois de amanhã.
    expect(quandoSai({ origin: "SDU", departs_at: "2026-12-03T02:00:00.000Z" }, now).quando).toBe(
      "Amanhã, quarta 02/12",
    );
  });
});
