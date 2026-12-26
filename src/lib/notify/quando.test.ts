import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { rotinaDe } from "@/lib/semanas/semanas";
import type { FlightRow } from "@/lib/trips/draft";
import type { AlertType, TripAlert } from "@/lib/trips/rules";
import { quandoAvisar, quandoAvisarDaNova } from "./quando";

// Os 16 exemplos aprovados pelo dono em 26/12/2026 (o número é o da linha):
// https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss
// Mudar uma linha pede a aprovação dele.

const AGORA = "2027-02-01T12:00:00Z"; // segunda, 9h em Brasília
const ROTINA = rotinaDe(
  [
    { id: "ida", active: true, ...PONTE_AEREA.rioSp },
    { id: "volta", active: true, ...PONTE_AEREA.spRio },
  ],
  "Rio de Janeiro",
);

/** Um voo daqui a tantos dias, ao meio-dia. */
const voo = (id: string, dias: number, rota = "SDU>CGH"): FlightRow => ({
  id,
  booking_id: `b-${id}`,
  airline: "G3",
  flight_number: null,
  origin: rota.split(">")[0],
  destination: rota.split(">")[1],
  departs_at: new Date(Date.parse("2027-02-01T15:00:00Z") + dias * 86_400_000).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const alerta = (type: AlertType, flights: FlightRow[], over: Partial<TripAlert> = {}) => ({
  key: "x",
  type,
  severity: "high" as const,
  title: "t",
  detail: "d",
  flightIds: flights.map((f) => f.id),
  bookingIds: flights.map((f) => f.booking_id),
  ...over,
});
const quando = (
  type: AlertType,
  flights: FlightRow[],
  over: Partial<TripAlert> = {},
  rotina = ROTINA,
) => quandoAvisar(alerta(type, flights, over), { flights, now: AGORA, rotina });

describe("exemplos 9 e 10: problema em viagem comprada", () => {
  const TIPOS: AlertType[] = [
    "repeated_leg",
    "conflict",
    "tight_connection",
    "duplicate",
    "bus_and_flight",
  ];
  it.each(TIPOS)("%s: na hora até 14 dias antes; depois disso, domingo", (tipo) => {
    expect(quando(tipo, [voo("a", 5), voo("b", 6)])).toBe("hora");
    expect(quando(tipo, [voo("a", 14)])).toBe("hora");
    expect(quando(tipo, [voo("a", 15)])).toBe("domingo");
    expect(quando(tipo, [voo("a", 40), voo("b", 41)])).toBe("domingo");
  });

  it("vale o próximo voo do problema, não o que já saiu", () => {
    expect(quando("repeated_leg", [voo("a", -1), voo("b", 20)])).toBe("domingo");
    expect(quando("repeated_leg", [voo("a", -1), voo("b", 2)])).toBe("hora");
  });
});

describe("exemplos 4 e 5: trecho sem passagem", () => {
  it("da rotina: a semana cuida dele (aviso de 7 dias e lista do resumo)", () => {
    expect(quando("missing_return", [voo("a", 2)])).toBe("app");
    expect(quando("missing_leg", [voo("a", 20), voo("b", 27)])).toBe("app");
  });

  it("fora da rotina: na hora até 7 dias antes; antes disso, domingo", () => {
    const fora = (dias: number) => [voo("a", dias, "GIG>SSA"), voo("b", dias + 5, "REC>GIG")];
    expect(quando("missing_leg", fora(7))).toBe("hora");
    expect(quando("missing_leg", fora(8))).toBe("domingo");
    // Sem monitores semanais não há rotina.
    expect(quando("missing_return", [voo("a", 3)], {}, null)).toBe("hora");
    expect(quando("missing_return", [voo("a", 30)], {}, null)).toBe("domingo");
  });

  it("já está na outra cidade, sem volta, fora da rotina: na hora", () => {
    expect(quando("missing_return", [voo("a", -1, "GIG>SSA")])).toBe("hora");
  });
});

describe("exemplo 13: crédito", () => {
  it("30 dias: domingo; na última semana, na hora", () => {
    expect(quando("credit_expiring", [], { severity: "medium" })).toBe("domingo");
    expect(quando("credit_expiring", [], { severity: "high" })).toBe("hora");
  });
});

it("conferência de data e check-in não passam por aqui", () => {
  expect(quando("check_date", [voo("a", 3)])).toBe("app");
  expect(quando("checkin", [voo("a", 1)])).toBe("app");
});

describe("exemplos 11 e 12: passagem nova no Gmail", () => {
  const nova = (...partidas: string[]) => quandoAvisarDaNova(partidas, AGORA);
  it("voo em até 7 dias: na hora; depois disso, domingo", () => {
    expect(nova("2027-02-04T07:00")).toBe("hora");
    expect(nova("2027-02-08T07:00")).toBe("hora");
    expect(nova("2027-02-09T07:00")).toBe("domingo");
    expect(nova("2027-03-01T07:00")).toBe("domingo");
  });
  it("com vários trechos, vale o próximo que ainda não saiu", () => {
    expect(nova("2027-01-20T07:00", "2027-02-03T07:00")).toBe("hora");
    expect(nova("2027-01-20T07:00", "2027-03-03T07:00")).toBe("domingo");
  });
  it("sem data lida, na hora; com tudo no passado, só no app", () => {
    expect(nova("")).toBe("hora");
    expect(nova()).toBe("hora");
    expect(nova("2027-01-20T07:00")).toBe("app");
  });
});
