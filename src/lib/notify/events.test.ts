import { describe, expect, it } from "vitest";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { corpoDoCelular, dueEvents, isQuietHours } from "./events";

const b: BookingRow = {
  id: "b1",
  locator: "X",
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 1,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-01",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
};
const f: FlightRow = {
  id: "f1",
  booking_id: "b1",
  airline: "G3",
  flight_number: "G3 1",
  origin: "CGH",
  destination: "SDU",
  departs_at: "2026-11-10T21:00:00.000Z",
  arrives_at: null,
  passenger: null,
  checkin_done: false,
  ignore_missing_leg: false,
};

describe("dueEvents", () => {
  const run = (now: string, flight = f) =>
    dueEvents({ bookings: [b], flights: [flight], credits: [], now });

  it("nada antes de abrir o check-in", () => {
    expect(run("2026-11-08T20:00:00.000Z")).toEqual([]);
  });

  it("primeiro aviso quando abre (48h Gol), segundo nas últimas 24h", () => {
    expect(run("2026-11-08T22:00:00.000Z").map((e) => e.key)).toEqual([
      "checkin-open:f1:2026-11-10T21:00:00.000Z",
    ]);
    const last = run("2026-11-10T00:00:00.000Z");
    expect(last.map((e) => [e.key, e.urgent])).toEqual([
      ["checkin-24h:f1:2026-11-10T21:00:00.000Z", true],
    ]);
    expect(last[0].botoes).toEqual([
      { rotulo: "Fazer check-in", href: expect.stringContaining("voegol.com.br") },
      { rotulo: "Ver a passagem", href: "/app/passagens/b1" },
    ]);
  });

  it("remarcação (novo horário) gera aviso novo; o mesmo horário mantém a chave", () => {
    const moved = { ...f, departs_at: "2026-11-11T21:00:00.000Z" };
    const a = run("2026-11-09T22:30:00.000Z", moved).map((e) => e.key);
    expect(a).toEqual(["checkin-open:f1:2026-11-11T21:00:00.000Z"]);
  });

  it("não avisa se o check-in já foi feito", () => {
    expect(run("2026-11-10T00:00:00.000Z", { ...f, checkin_done: true })).toEqual([]);
  });
});

describe("texto que cabe no celular", () => {
  it("o comum passa inteiro; o comprido perde as últimas linhas e diz onde está o resto", () => {
    expect(corpoDoCelular("Voo às 07:00.\nPortão 3.")).toBe("Voo às 07:00.\nPortão 3.");
    const linhas = Array.from({ length: 80 }, (_, i) => `${i} · ação às 07:00 por R$ 240 · Gol`);
    const r = corpoDoCelular(linhas.join("\n")).split("\n");
    expect(r.at(-1)).toBe("O resto está no app.");
    expect(linhas.slice(0, r.length - 1)).toEqual(r.slice(0, -1));
    expect(Buffer.byteLength(r.join("\n"))).toBeLessThan(2_600);
    expect(Buffer.byteLength(corpoDoCelular("ã".repeat(5_000)))).toBeLessThan(2_600);
  });
});

describe("isQuietHours", () => {
  it("23h–7h em São Paulo cruza a meia-noite", () => {
    expect(isQuietHours("2026-11-03T02:30:00.000Z", "America/Sao_Paulo", "23:00", "07:00")).toBe(
      true,
    ); // 23:30
    expect(
      isQuietHours("2026-11-03T09:59:00.000Z", "America/Sao_Paulo", "23:00:00", "07:00:00"),
    ).toBe(true); // 06:59
    expect(isQuietHours("2026-11-03T10:00:00.000Z", "America/Sao_Paulo", "23:00", "07:00")).toBe(
      false,
    ); // 07:00
    expect(isQuietHours("2026-11-03T18:00:00.000Z", "America/Sao_Paulo", "23:00", "07:00")).toBe(
      false,
    );
  });

  it("início igual ao fim desliga a janela", () => {
    expect(isQuietHours("2026-11-03T02:30:00.000Z", "America/Sao_Paulo", "00:00", "00:00")).toBe(
      false,
    );
  });
});
