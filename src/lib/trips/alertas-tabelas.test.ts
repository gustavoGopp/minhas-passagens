import { describe, expect, it } from "vitest";
import type { BookingRow, FlightRow } from "./draft";
import { averageByRoute } from "./reports";
import { computeAlerts } from "./rules";

// Tabelas 3 e 4 aprovadas pelo dono em 23/12/2026 (issues 121 e 128). Mudar uma linha
// pede a aprovação dele.

// Mora no Rio e olha o app em 10/12, às 9h de Brasília.
const NOW = "2026-12-10T12:00:00.000Z";

const reserva = (id: string, o: Partial<BookingRow> = {}): BookingRow => ({
  id,
  locator: id,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 50000,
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

/** Trecho com partida no horário de Brasília; voo dura 1h, ônibus não informa a chegada. */
const trecho = (
  id: string,
  booking_id: string,
  rota: string,
  partida: string,
  o: Partial<FlightRow> = {},
): FlightRow => {
  const sai = new Date(`${partida}:00-03:00`).toISOString();
  const airline = o.airline ?? "G3";
  const [origin, destination] = rota.split("-");
  return {
    id,
    booking_id,
    airline,
    flight_number: null,
    origin,
    destination,
    departs_at: sai,
    arrives_at: airline === "BUS" ? null : new Date(Date.parse(sai) + 3_600_000).toISOString(),
    passenger: null,
    checkin_done: true,
    ignore_missing_leg: false,
    ...o,
  };
};

const alertas = (flights: FlightRow[], now = NOW, bookings?: BookingRow[]) =>
  computeAlerts({
    bookings: bookings ?? [...new Set(flights.map((f) => f.booking_id))].map((id) => reserva(id)),
    flights,
    now,
    homeCity: "Rio de Janeiro",
  });
const tipos = (flights: FlightRow[], now = NOW) => alertas(flights, now).map((a) => a.type);

describe("tabela 3: trecho faltando (issue 121)", () => {
  const ida = (o: Partial<FlightRow> = {}) => trecho("a", "1", "SDU-CGH", "2026-12-14T07:00", o);

  it("1. ida em 14/12 sem volta e próximo voo em 25/01: falta a volta", () => {
    const r = alertas([ida(), trecho("b", "2", "SDU-CGH", "2027-01-25T07:00")]);
    const volta = r.filter((a) => a.flightIds.includes("a"));
    expect(volta).toHaveLength(1);
    expect(volta[0]).toMatchObject({
      key: "return:a",
      type: "missing_return",
      title: "Volta não comprada: São Paulo → Rio de Janeiro",
    });
  });

  it("2. próximo voo em 11/01: continua o alerta de trecho faltando", () => {
    const r = alertas([ida(), trecho("b", "2", "SDU-CGH", "2027-01-11T07:00")]);
    expect(r.filter((a) => a.flightIds.includes("a")).map((a) => a.type)).toEqual(["missing_leg"]);
  });

  it("3. ida em 14/12 e volta em 17/12: nenhum alerta", () => {
    expect(tipos([ida(), trecho("b", "2", "CGH-SDU", "2026-12-17T19:00")])).toEqual([]);
  });

  it("4. 'Volto por outro meio' silencia, também com outro voo depois", () => {
    const f = ida({ ignore_missing_return: true });
    expect(tipos([f])).toEqual([]);
    const r = alertas([f, trecho("b", "2", "SDU-CGH", "2027-01-25T07:00")]);
    expect(r.filter((a) => a.flightIds.includes("a"))).toEqual([]);
  });

  it("5. ida em 10/03 e próximo voo em 20/04: só a partir de 45 dias antes da ida", () => {
    const f = [
      trecho("a", "1", "SDU-CGH", "2027-03-10T07:00"),
      trecho("b", "2", "SDU-CGH", "2027-04-20T07:00"),
    ];
    expect(tipos(f)).toEqual([]);
    expect(tipos(f, "2027-01-23T12:00:00.000Z")).toEqual([]);
    expect(alertas(f, "2027-01-25T12:00:00.000Z").map((a) => a.key)).toEqual(["return:a"]);
  });

  // Fora da tabela: proteções contra alarme falso.
  it("chegou em casa: o próximo voo longe não gera alerta", () => {
    const f = [
      trecho("a", "1", "CGH-SDU", "2026-12-14T07:00"),
      trecho("b", "2", "CGH-SDU", "2027-02-20T07:00"),
    ];
    expect(tipos(f)).toEqual([]);
  });

  it("o próximo voo sai de outro aeroporto da mesma cidade: não falta volta", () => {
    const f = [ida(), trecho("b", "2", "GRU-GIG", "2027-01-25T07:00")];
    expect(tipos(f)).toEqual([]);
  });

  it("duas pessoas na mesma ida: um alerta só, e um toque em 'Volto por outro meio' basta", () => {
    const outra = (o: Partial<FlightRow> = {}) => ({ ...ida(o), id: "a2" });
    const depois = trecho("b", "2", "SDU-CGH", "2027-01-25T07:00");
    const doA = (l: FlightRow[]) => alertas(l).filter((a) => a.bookingIds.includes("1"));
    expect(doA([ida(), outra(), depois])).toHaveLength(1);
    expect(doA([ida({ ignore_missing_return: true }), outra(), depois])).toEqual([]);
    expect(doA([ida(), outra({ ignore_missing_return: true }), depois])).toEqual([]);
  });
});

describe("tabela 4: alarmes falsos (issue 128)", () => {
  const volta = trecho("v", "1", "CGH-SDU", "2026-12-17T19:00");

  it("1. duas pessoas na mesma passagem, no mesmo voo: nenhum alerta", () => {
    const a = trecho("a", "1", "SDU-CGH", "2026-12-14T07:00", { passenger: "Ana" });
    const b = { ...a, id: "b", passenger: "Bruno" };
    expect(tipos([a, b, volta, { ...volta, id: "v2" }])).toEqual([]);
  });

  const primeiro = trecho("a", "1", "CGH-SDU", "2026-12-14T07:00");
  it("2. conexão de 45 min na mesma passagem: nenhum alerta", () => {
    expect(tipos([primeiro, trecho("b", "1", "SDU-GIG", "2026-12-14T08:45")])).toEqual([]);
  });

  it("3. conexão de 45 min em passagens separadas: conexão curta", () => {
    expect(tipos([primeiro, trecho("b", "2", "SDU-GIG", "2026-12-14T08:45")])).toEqual([
      "tight_connection",
    ]);
  });

  it.each([
    ["ônibus antes, horários cruzados", "18:00", "19:00"],
    ["ônibus antes, sem cruzar", "06:00", "19:00"],
    ["voo antes", "21:00", "19:00"],
  ])("4. ônibus e voo no mesmo dia e rota: um recado só (%s)", (_, onibus, voo) => {
    const r = alertas([
      trecho("a", "1", "CGH-SDU", `2026-12-17T${onibus}`, { airline: "BUS" }),
      trecho("b", "2", "CGH-SDU", `2026-12-17T${voo}`),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      type: "bus_and_flight",
      detail: "Você tem ônibus e voo nesse dia. Cancele o que não for usar.",
    });
  });

  it("5. dois voos no mesmo dia e rota, em passagens separadas: compra duplicada", () => {
    expect(
      tipos([
        trecho("a", "1", "CGH-SDU", "2026-12-17T07:00"),
        trecho("b", "2", "CGH-SDU", "2026-12-17T19:00"),
      ]),
    ).toContain("duplicate");
  });

  it("6. a média da rota separa ônibus de voo", () => {
    const bookings = [
      reserva("1", { airline: "BUS", amount_cents: 15000 }),
      reserva("2", { amount_cents: 50000 }),
    ];
    const flights = [
      trecho("a", "1", "CGH-SDU", "2026-12-17T07:00", { airline: "BUS" }),
      trecho("b", "2", "CGH-SDU", "2026-12-18T19:00"),
    ];
    expect(averageByRoute(bookings, flights)).toEqual([
      { route: "CGH→SDU", legs: 1, avgCents: 15000, onibus: true },
      { route: "CGH→SDU", legs: 1, avgCents: 50000 },
    ]);
  });

  // Fora da tabela.
  it("dois voos e um ônibus no mesmo dia e rota: os dois recados", () => {
    const t = tipos([
      trecho("a", "1", "CGH-SDU", "2026-12-17T07:00"),
      trecho("b", "2", "CGH-SDU", "2026-12-17T19:00"),
      trecho("c", "3", "CGH-SDU", "2026-12-17T22:00", { airline: "BUS" }),
    ]);
    expect(t).toContain("duplicate");
    expect(t).toContain("bus_and_flight");
    expect(t).not.toContain("conflict");
  });

  it("ônibus e voo que já passaram: nenhum recado", () => {
    const f = [
      trecho("a", "1", "CGH-SDU", "2026-12-03T07:00", { airline: "BUS" }),
      trecho("b", "2", "CGH-SDU", "2026-12-03T19:00"),
    ];
    expect(tipos(f)).toEqual([]);
  });

  it("horários cruzados em rotas diferentes continuam sendo conflito, mesmo na mesma passagem", () => {
    const f = [
      trecho("a", "1", "SDU-CGH", "2026-12-14T07:00"),
      trecho("b", "1", "GIG-GRU", "2026-12-14T07:30"),
    ];
    expect(tipos(f)).toContain("conflict");
  });
});
