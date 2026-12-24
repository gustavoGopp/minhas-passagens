import { describe, expect, it } from "vitest";
import {
  buildCalendar,
  escapeText,
  feedFlights,
  flightTitle,
  foldLine,
  icsDate,
  type FeedBooking,
  type FeedFlight,
} from "./ics";

// Calendário no celular (.ics, RFC 5545): um evento por trecho de passagem ativa,
// horários em UTC, sem localizador, sem nome do passageiro e sem valores
// (decisão do dono em 01/12: o link pode vazar).

const NOW = "2026-12-01T12:00:00.000Z";
const APP = "https://app.example.com";

const bookings: FeedBooking[] = [
  { id: "b-ativa", status: "active" },
  { id: "b-cancelada", status: "cancelled" },
  { id: "b-remarcada", status: "rebooked" },
];

const voo = (patch: Partial<FeedFlight> = {}): FeedFlight => ({
  id: "f-1",
  booking_id: "b-ativa",
  airline: "LA",
  flight_number: "LA3001",
  origin: "SDU",
  destination: "CGH",
  departs_at: "2026-12-07T09:05:00.000Z",
  arrives_at: "2026-12-07T10:10:00.000Z",
  updated_at: "2026-11-30T10:00:00.000Z",
  ...patch,
});

describe("peças do .ics", () => {
  it("data em UTC no formato do calendário", () => {
    expect(icsDate("2026-12-07T09:05:00.000Z")).toBe("20261207T090500Z");
  });

  it("escapa barra, ponto e vírgula, vírgula e quebra de linha", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });

  it("dobra linha longa em 75 bytes sem partir acento", () => {
    const longa = `SUMMARY:${"ã".repeat(60)}`;
    const dobrada = foldLine(longa);
    for (const parte of dobrada.split("\r\n ")) {
      expect(new TextEncoder().encode(parte).length).toBeLessThanOrEqual(75);
    }
    expect(dobrada.replace(/\r\n /g, "")).toBe(longa);
  });
});

describe("flightTitle", () => {
  it("rota e voo, sem repetir a companhia", () => {
    expect(flightTitle(voo())).toBe("SDU → CGH · LA 3001");
    expect(flightTitle(voo({ flight_number: "3001" }))).toBe("SDU → CGH · LA 3001");
  });

  it("sem número: o nome da companhia; ônibus diz Ônibus", () => {
    expect(flightTitle(voo({ airline: "G3", flight_number: null }))).toBe("SDU → CGH · Gol");
    expect(flightTitle(voo({ airline: "BUS", flight_number: null }))).toBe("SDU → CGH · Ônibus");
  });
});

describe("feedFlights", () => {
  it("só trechos de passagem ativa, do último ano em diante, em ordem", () => {
    const lista = feedFlights(
      [
        voo({ id: "depois", departs_at: "2027-01-10T10:00:00.000Z" }),
        voo({ id: "antes" }),
        voo({ id: "cancelada", booking_id: "b-cancelada" }),
        voo({ id: "remarcada", booking_id: "b-remarcada" }),
        voo({ id: "velha", departs_at: "2025-11-01T10:00:00.000Z" }),
      ],
      bookings,
      NOW,
    );
    expect(lista.map((f) => f.id)).toEqual(["antes", "depois"]);
  });
});

describe("buildCalendar", () => {
  const ics = buildCalendar({
    flights: [voo(), voo({ id: "f-2", arrives_at: null, booking_id: "b-cancelada" })],
    bookings,
    appUrl: APP,
    now: NOW,
  });

  it("linhas terminam em CRLF e o calendário abre e fecha", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/);
  });

  it("um evento por trecho ativo, com UID estável, UTC e o link da passagem", () => {
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("UID:f-1@minhas-passagens");
    expect(ics).toContain("DTSTART:20261207T090500Z");
    expect(ics).toContain("DTEND:20261207T101000Z");
    expect(ics).toContain("SUMMARY:SDU → CGH · LA 3001");
    expect(ics).toContain(`URL:${APP}/app/passagens/b-ativa`);
  });

  it("sem localizador, sem nome e sem valores", () => {
    expect(ics).not.toMatch(/Localizador|locator|R\$|BRL|ATTENDEE|ORGANIZER/i);
  });

  it("ônibus sem chegada dura 6h30, sem dizer que sai do aeroporto (issue 126)", () => {
    const onibus = voo({
      airline: "BUS",
      flight_number: null,
      departs_at: "2026-12-11T02:30:00.000Z",
      arrives_at: null,
    });
    const doOnibus = (f: FeedFlight) =>
      buildCalendar({ flights: [f], bookings, appUrl: APP, now: NOW });
    expect(doOnibus(onibus)).toContain("DTEND:20261211T090000Z");
    expect(doOnibus(onibus)).not.toContain("LOCATION");
    expect(doOnibus({ ...onibus, arrives_at: "2026-12-11T08:40:00.000Z" })).toContain(
      "DTEND:20261211T084000Z",
    );
  });

  it("voo traz o aeroporto de saída; fora da lista de aeroportos, sem local", () => {
    expect(ics).toContain("LOCATION:Santos Dumont (SDU)");
    const fora = buildCalendar({
      flights: [voo({ origin: "ZZZ" })],
      bookings,
      appUrl: APP,
      now: NOW,
    });
    expect(fora).not.toContain("LOCATION");
  });

  it("trecho sem chegada dura uma hora", () => {
    const sem = buildCalendar({
      flights: [voo({ arrives_at: null })],
      bookings,
      appUrl: APP,
      now: NOW,
    });
    expect(sem).toContain("DTEND:20261207T100500Z");
  });
});
