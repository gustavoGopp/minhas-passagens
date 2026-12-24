import { describe, expect, it } from "vitest";
import type { Achado } from "@/lib/mail/candidatos";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { emptyLeg, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import type { TripAlert } from "@/lib/trips/rules";
import { achadosNoEmail, lidoAte, problemasDasViagens } from "./tudo-certo-dados";

const voo = (id: string, departs_at: string): FlightRow => ({
  id,
  booking_id: `b-${id}`,
  airline: "G3",
  flight_number: null,
  origin: "SDU",
  destination: "CGH",
  departs_at,
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const V11 = voo("v11", "2027-01-11T10:00:00Z");
const V18 = voo("v18", "2027-01-18T10:00:00Z");
const alerta = (type: TripAlert["type"], ids: string[]): TripAlert => ({
  key: type,
  type,
  severity: "high",
  title: "Título",
  detail: "Detalhe",
  flightIds: ids,
  bookingIds: ids.map((i) => `b-${i}`),
});
const mudanca = (key: string): MudancaDeVoo => ({
  key,
  titulo: "t",
  texto: "x",
  urgente: false,
  emails: [],
});
const problemas = (alerts: TripAlert[], mudancas: MudancaDeVoo[] = []) =>
  problemasDasViagens({
    alerts,
    mudancas,
    flights: [V11, V18],
    bookings: [V11, V18].map((f) => ({ id: f.booking_id, status: "active" }) as BookingRow),
    now: "2027-01-08T12:00:00Z",
  });

describe("problemas em viagem comprada", () => {
  it("compra em dobro, horários que se cruzam e ônibus com voo contam, com o dia da viagem", () => {
    for (const tipo of ["duplicate", "conflict", "repeated_leg", "bus_and_flight"] as const)
      expect(problemas([alerta(tipo, ["v11"])])).toMatchObject([{ dia: "2027-01-11" }]);
  });

  it("check-in, crédito, data a conferir e trecho faltando não tiram o tudo certo", () => {
    for (const tipo of [
      "checkin",
      "credit_expiring",
      "check_date",
      "missing_leg",
      "missing_return",
    ] as const)
      expect(problemas([alerta(tipo, ["v11"])])).toEqual([]);
  });

  it("o dia é o do primeiro voo que ainda vai sair", () => {
    const passado = voo("v04", "2027-01-04T10:00:00Z");
    const [p] = problemasDasViagens({
      alerts: [alerta("repeated_leg", ["v04", "v11"])],
      mudancas: [],
      flights: [passado, V11],
      bookings: [],
      now: "2027-01-08T12:00:00Z",
    });
    expect(p.dia).toBe("2027-01-11");
  });

  it("e-mail de mudança e dois bilhetes só no Gmail", () => {
    expect(problemas([], [mudanca("voo-mudou:v18:2027-01-18T09:00")])).toEqual([
      {
        dia: "2027-01-18",
        motivo: "Este horário pode ter mudado.",
        href: "/app/passagens/importar",
      },
    ]);
    expect(problemas([], [mudanca("dois-bilhetes:CGH-SDU:2027-01-14T19:00")])).toMatchObject([
      { dia: "2027-01-14", motivo: "Parece haver dois bilhetes pagos para o mesmo voo." },
    ]);
  });
});

describe("compras que esperam confirmação", () => {
  const achado = (over: Partial<Achado["draft"]> = {}, classe: string | null = "confirmation") =>
    ({
      id: "c",
      receivedAt: "",
      criadoEm: "",
      messageId: null,
      classe,
      draft: {
        locator: "ABC123",
        status: "active",
        legs: [
          {
            ...emptyLeg("G3"),
            origin: "CGH",
            destination: "SDU",
            departure_local: "2027-01-14T19:00",
          },
        ],
        ...over,
      },
    }) as Achado;

  it("cada trecho vira rota e dia", () => {
    expect(achadosNoEmail([achado()])).toEqual([{ de: "CGH", para: "SDU", dia: "2027-01-14" }]);
  });

  it("cancelamento não é compra, e derruba a compra de mesmo código", () => {
    expect(achadosNoEmail([achado({ status: "cancelled" })])).toEqual([]);
    expect(achadosNoEmail([achado(), achado({}, "cancellation")])).toEqual([]);
  });
});

describe("até quando o app leu", () => {
  const ok = "2027-01-08T09:10:00Z";
  it("sem fila, vale a última leitura que deu certo", () => {
    expect(lidoAte(ok, null)).toBe(ok);
    expect(lidoAte(null, null)).toBeNull();
  });
  it("com e-mail parado na fila, vale a hora em que ele entrou", () => {
    expect(lidoAte(ok, "2027-01-06T10:00:00+00:00")).toBe("2027-01-06T10:00:00+00:00");
    expect(lidoAte(ok, "2027-01-08T09:20:00Z")).toBe(ok);
    expect(lidoAte(null, "2027-01-08T09:20:00Z")).toBeNull();
  });
});
