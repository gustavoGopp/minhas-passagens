import { describe, expect, it } from "vitest";
import { dueEvents } from "@/lib/notify/events";
import { airlineName, isBus } from "./airlines";
import { checkinState } from "./checkin";
import {
  draftFromRows,
  draftSchema,
  emptyDraft,
  rowsFromDraft,
  type BookingRow,
  type FlightRow,
} from "./draft";
import { computeAlerts } from "./rules";

const onibus = (over: Record<string, unknown> = {}) => ({
  airline: "BUS",
  flight_number: "",
  origin: "CGH",
  destination: "SDU",
  origin_place: "Barra Funda",
  destination_place: "Leblon",
  departure_local: "2027-01-14T22:50",
  arrival_local: "",
  passenger: "",
  ...over,
});
const rascunho = (over: Record<string, unknown> = {}) => ({
  ...emptyDraft("2026-11-30T12:00:00.000Z"),
  airline: "BUS",
  seller: "Buser",
  locator: "TESTE1",
  legs: [onibus()],
  ...over,
});

const booking = (over: Partial<BookingRow> = {}): BookingRow => ({
  id: "b1",
  locator: "TESTE1",
  airline: "BUS",
  seller: "Buser",
  channel: "airline",
  amount_cents: null,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: null,
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...over,
});
const trecho = (over: Partial<FlightRow> = {}): FlightRow => ({
  id: "f1",
  booking_id: "b1",
  airline: "BUS",
  flight_number: null,
  origin: "CGH",
  destination: "SDU",
  departs_at: "2027-01-15T01:50:00.000Z", // 14/01 22:50 em São Paulo
  arrives_at: null,
  passenger: null,
  checkin_done: false,
  ignore_missing_leg: false,
  origin_place: "Barra Funda",
  destination_place: "Leblon",
  ...over,
});

describe("passagem de ônibus", () => {
  it("ônibus é um tipo com nome próprio", () => {
    expect(isBus("BUS")).toBe(true);
    expect(isBus("AD")).toBe(false);
    expect(airlineName("BUS")).toBe("Ônibus");
  });

  it("guarda o ponto de embarque e o de desembarque", () => {
    const { booking: b, flights } = rowsFromDraft(draftSchema.parse(rascunho()));
    expect(b).toMatchObject({ airline: "BUS", seller: "Buser", locator: "TESTE1" });
    expect(flights[0]).toMatchObject({
      airline: "BUS",
      origin: "CGH",
      destination: "SDU",
      origin_place: "Barra Funda",
      destination_place: "Leblon",
      departs_at: "2027-01-15T01:50:00.000Z",
      flight_number: null,
    });
  });

  it("voo não guarda ponto de embarque", () => {
    const d = draftSchema.parse(
      rascunho({ airline: "AD", legs: [onibus({ airline: "AD", origin_place: "Portão 3" })] }),
    );
    expect(rowsFromDraft(d).flights[0]).toMatchObject({
      origin_place: null,
      destination_place: null,
    });
  });

  it("rascunho antigo, sem os campos de ponto, continua válido", () => {
    const semPontos: Record<string, unknown> = onibus({ airline: "AD" });
    delete semPontos.origin_place;
    delete semPontos.destination_place;
    const d = draftSchema.parse(rascunho({ airline: "AD", legs: [semPontos] }));
    expect(rowsFromDraft(d).flights[0].origin_place).toBeNull();
  });

  it("recusa misturar ônibus e voo na mesma passagem", () => {
    const misto = draftSchema.safeParse(
      rascunho({ legs: [onibus(), onibus({ airline: "AD", origin: "SDU", destination: "CGH" })] }),
    );
    expect(misto.success).toBe(false);
    expect(misto.error?.issues[0].message).toBe(
      "Ônibus e voo ficam em passagens separadas. Cadastre uma passagem para cada.",
    );
    const companhiaDeVoo = draftSchema.safeParse(rascunho({ airline: "AD" }));
    expect(companhiaDeVoo.success).toBe(false);
  });

  it("recusa ponto de embarque maior que 80 letras", () => {
    const r = draftSchema.safeParse(rascunho({ legs: [onibus({ origin_place: "x".repeat(81) })] }));
    expect(r.success).toBe(false);
  });

  it("a passagem salva volta para o formulário com os pontos", () => {
    const d = draftFromRows(booking(), [trecho()]);
    expect(d.legs[0]).toMatchObject({
      airline: "BUS",
      origin_place: "Barra Funda",
      destination_place: "Leblon",
      departure_local: "2027-01-14T22:50",
    });
  });

  it("ônibus não tem check-in: nem estado, nem aviso", () => {
    // 10 horas antes da partida: um voo estaria com o check-in aberto e urgente.
    const now = "2027-01-14T15:50:00.000Z";
    expect(checkinState(trecho(), now)).toEqual({ state: "none" });
    expect(checkinState(trecho({ airline: "AD" }), now).state).toBe("open");
    const entrada = { bookings: [booking()], flights: [trecho()], credits: [], now };
    expect(dueEvents(entrada).filter((e) => e.key.startsWith("checkin"))).toEqual([]);
    expect(computeAlerts(entrada).filter((a) => a.type === "checkin")).toEqual([]);
  });

  it("sem chegada informada, o ônibus conta 6h30 de viagem (voo conta 1h10)", () => {
    const voo = trecho({
      id: "f2",
      booking_id: "b2",
      airline: "AD",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-01-15T05:00:00.000Z", // 3h10 depois da saída do ônibus
    });
    const bookings = [booking(), booking({ id: "b2", airline: "AD", locator: "TESTE2" })];
    const now = "2027-01-10T12:00:00.000Z";
    const comOnibus = computeAlerts({ bookings, flights: [trecho(), voo], now });
    expect(comOnibus.map((a) => a.type)).toContain("conflict");
    const comVoo = computeAlerts({ bookings, flights: [trecho({ airline: "AD" }), voo], now });
    expect(comVoo.map((a) => a.type)).not.toContain("conflict");
  });
});
