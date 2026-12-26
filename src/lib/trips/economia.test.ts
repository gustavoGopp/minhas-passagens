import { describe, expect, test } from "vitest";
import type { Resumo } from "@/lib/prices/opiniao";
import type { BookingRow, FlightRow } from "./draft";
import { economiaDoAno } from "./economia";

const resumo: Resumo = {
  precos: 27,
  datas: 13,
  menorCents: 22600,
  baratoAteCents: 26300,
  meioCents: 28200,
  datasBaratas: 4,
};
const compra = (b: Partial<BookingRow> = {}): BookingRow => ({
  id: "b1",
  locator: null,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 25900,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-12-26",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...b,
});
const voo = (f: Partial<FlightRow> = {}): FlightRow => ({
  id: "f1",
  booking_id: "b1",
  airline: "G3",
  flight_number: null,
  origin: "CGH",
  destination: "SDU",
  departs_at: "2027-03-25T23:00:00Z",
  arrives_at: null,
  passenger: null,
  checkin_done: false,
  ...f,
});
const comparador = {
  pertoDeFeriado: (d: string) => d === "2027-04-01",
  historico: (t: { origin: string }) => ({
    perto: null,
    longe: t.origin === "CGH" ? resumo : null,
  }),
};
const conta = (bookings: BookingRow[], flights: FlightRow[]) => {
  const e = economiaDoAno("2026", bookings, flights, comparador);
  return { ...e, compras: e.compras.map((c) => c.cents) };
};

describe("economia do ano", () => {
  test("soma o que economizou e desconta o que pagou a mais", () => {
    const e = economiaDoAno(
      "2026",
      [compra(), compra({ id: "b2", amount_cents: 31000 })],
      [voo(), voo({ id: "f2", booking_id: "b2" })],
      comparador,
    );
    expect(e.totalCents).toBe(-500);
    expect(e.compras.map((c) => [c.cents, c.rota, c.data])).toEqual([
      [2300, "CGH → SDU", "25/03/2027"],
      [-2800, "CGH → SDU", "25/03/2027"],
    ]);
  });

  test("sem base, de milhas, cancelada, sem valor, sem uso, ônibus e de outro ano não contam", () => {
    const fora: [Partial<BookingRow>, Partial<FlightRow>][] = [
      [{}, { origin: "SDU", destination: "CGH" }],
      [{}, { departs_at: "2027-04-02T01:00:00Z" }], // 01/04 à noite no aeroporto: feriado
      [{ channel: "miles" }, {}],
      [{ status: "cancelled" }, {}],
      [{ status: "rebooked" }, {}],
      [{ amount_cents: null }, {}],
      [{ amount_cents: 0 }, {}],
      [{ currency: "USD" }, {}],
      [{ purchased_on: null }, {}],
      [{ purchased_on: "2025-12-31" }, {}],
      [{}, { sem_uso: "nao_viajo" }],
      [{}, { airline: "BUS" }],
    ];
    for (const [b, f] of fora)
      expect(conta([compra(b)], [voo(f)]), JSON.stringify([b, f])).toEqual({
        totalCents: 0,
        compras: [],
      });
    expect(conta([compra()], [])).toEqual({ totalCents: 0, compras: [] });
  });
});
