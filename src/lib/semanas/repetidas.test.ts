import { describe, expect, it } from "vitest";
import { dueEvents } from "@/lib/notify/events";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { pendencias } from "@/lib/trips/pendencias";
import { alertasDaPessoa } from "./repetidas";
import { rotinaDe } from "./semanas";

// Tabela da quarta entrega, parte 1, aprovada pelo dono em 23/12/2026 no chat do projeto.
// Cada "linha N" é uma linha dela. Quem mora no Rio e olha o app em 24/12/2026.
const AGORA = "2026-12-24T15:00:00Z";
const ROTINA = rotinaDe(
  [
    { id: "ida", active: true, ...PONTE_AEREA.rioSp },
    { id: "volta", active: true, ...PONTE_AEREA.spRio },
  ],
  "Rio de Janeiro",
)!;

/** Cada trecho numa passagem própria, com a partida no horário de Brasília. */
function voo(local: string, rota: string, over: Partial<FlightRow> = {}): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id: `f-${local}`,
    booking_id: `p-${local}`,
    airline: "G3",
    flight_number: null,
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ...over,
  };
}
const passagens = (flights: FlightRow[], canceladas: string[] = []) =>
  [...new Set(flights.map((f) => f.booking_id))].map(
    (id) =>
      ({
        id,
        status: canceladas.includes(id) ? "cancelled" : "active",
        purchased_on: null,
        source: "manual",
      }) as BookingRow,
  );
const alertas = (flights: FlightRow[], over: { canceladas?: string[]; now?: string } = {}) =>
  alertasDaPessoa({
    bookings: passagens(flights, over.canceladas),
    flights,
    now: over.now ?? AGORA,
    homeCity: "Rio de Janeiro",
    rotina: ROTINA,
  });
const tipos = (...a: Parameters<typeof alertas>) => alertas(...a).map((x) => x.type);
const repetidas = (...a: Parameters<typeof alertas>) =>
  alertas(...a).filter((x) => x.type === "repeated_leg");

const ONIBUS = voo("2027-01-31T22:00", "SDU>CGH", { airline: "BUS" });
const SEGUNDA = voo("2027-02-01T07:00", "SDU>CGH");
const VOLTA = voo("2027-02-04T19:00", "CGH>SDU");

describe("passagem repetida na semana", () => {
  it("linha 1: ônibus no domingo 31/01 e avião na segunda 01/02 → duas idas, um aviso só", () => {
    const lista = alertas([ONIBUS, SEGUNDA, VOLTA]);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({
      type: "repeated_leg",
      title: "Duas idas na mesma semana: dom 31/01 e seg 01/02",
      detail:
        "Ônibus dom 31/01 às 22:00, SDU → CGH; Gol seg 01/02 às 07:00, SDU → CGH. Cancele a que não for usar.",
      bookingIds: [ONIBUS.booking_id, SEGUNDA.booking_id],
    });
  });

  it("linha 2: duas voltas, quinta e sexta", () => {
    const [a] = repetidas([SEGUNDA, VOLTA, voo("2027-02-05T08:00", "CGH>SDU")]);
    expect(a.title).toBe("Duas voltas na mesma semana: qui 04/02 e sex 05/02");
  });

  it("linha 3: cancelada uma das duas, o aviso some", () => {
    const lista = alertas([ONIBUS, SEGUNDA, VOLTA], { canceladas: [ONIBUS.booking_id] });
    expect(lista).toEqual([]);
  });

  it("linha 4: vai domingo, volta terça e vai de novo na quarta → não avisa", () => {
    const vai = [
      voo("2027-01-31T14:00", "SDU>CGH"),
      voo("2027-02-02T19:00", "CGH>SDU"),
      voo("2027-02-03T07:00", "SDU>CGH"),
    ];
    expect(repetidas([...vai, VOLTA])).toEqual([]);
  });

  it("linha 5: as duas no mesmo dia → só o aviso que já existia", () => {
    const outra = voo("2027-02-01T09:00", "SDU>CGH");
    expect(tipos([SEGUNDA, outra, VOLTA])).toContain("duplicate");
    expect(repetidas([SEGUNDA, outra, VOLTA])).toEqual([]);
    const onibus = voo("2027-02-01T09:30", "SDU>CGH", { airline: "BUS" });
    expect(tipos([SEGUNDA, onibus, VOLTA])).toEqual(["bus_and_flight"]);
  });
});

describe("passagem repetida: bordas", () => {
  it("fica até a última sair: com a primeira já usada ainda dá para cancelar a outra", () => {
    const voos = [ONIBUS, SEGUNDA, VOLTA];
    expect(repetidas(voos, { now: "2027-02-01T03:00:00Z" })).toHaveLength(1);
    expect(repetidas(voos, { now: "2027-02-01T10:00:00Z" })).toEqual([]);
  });

  it("GIG → GRU no domingo e SDU → CGH na segunda são a mesma ida", () => {
    expect(repetidas([voo("2027-01-31T14:00", "GIG>GRU"), SEGUNDA, VOLTA])).toHaveLength(1);
  });

  it("GIG → GRU que segue para Salvador é conexão, não é ida", () => {
    const salvador = [
      voo("2027-01-31T10:00", "GIG>GRU", { arrives_at: "2027-01-31T14:05:00Z" }),
      voo("2027-01-31T13:00", "GRU>SSA"),
      voo("2027-01-31T20:00", "SSA>GIG"),
    ];
    expect(repetidas([...salvador, SEGUNDA, VOLTA])).toEqual([]);
  });

  it("linha 4 com volta por outra cidade: Campinas ou conexão em Confins também é volta", () => {
    const ida = voo("2027-01-31T14:00", "SDU>CGH");
    const denovo = voo("2027-02-03T07:00", "SDU>CGH");
    const porCampinas = voo("2027-02-02T19:00", "VCP>SDU");
    expect(repetidas([ida, porCampinas, denovo, VOLTA])).toEqual([]);
    const porConfins = [voo("2027-02-02T15:00", "CGH>CNF"), voo("2027-02-02T18:00", "CNF>SDU")];
    expect(repetidas([ida, ...porConfins, denovo, VOLTA])).toEqual([]);
  });

  it("com três idas, o aviso não sai de novo quando a primeira fica para trás", () => {
    const terca = voo("2027-02-02T07:00", "SDU>CGH");
    const [antes] = repetidas([ONIBUS, SEGUNDA, terca]);
    const [depois] = repetidas([SEGUNDA, terca]);
    expect(depois.key).toBe(antes.key);
  });

  it("idas de semanas diferentes não são repetidas", () => {
    expect(repetidas([SEGUNDA, voo("2027-02-07T14:00", "SDU>CGH")])).toEqual([]);
  });

  it("quem disse que voltou por outro meio entre as duas não recebe o aviso", () => {
    expect(repetidas([ONIBUS, { ...SEGUNDA, ignore_missing_leg: true }, VOLTA])).toEqual([]);
    expect(repetidas([{ ...ONIBUS, ignore_missing_return: true }, SEGUNDA, VOLTA])).toEqual([]);
  });

  it("duas pessoas na mesma passagem não são duas idas", () => {
    const duas = [
      { ...SEGUNDA, passenger: "Fulano" },
      { ...SEGUNDA, id: "f2", passenger: "Beltrana" },
    ];
    expect(repetidas([...duas, VOLTA])).toEqual([]);
  });

  it("três idas na semana: um aviso com as três", () => {
    const [a, ...resto] = repetidas([ONIBUS, SEGUNDA, voo("2027-02-02T07:00", "SDU>CGH")]);
    expect(resto).toEqual([]);
    expect(a.title).toBe("3 idas na mesma semana: dom 31/01, seg 01/02 e ter 02/02");
  });

  it("sem rotina (nenhum monitor semanal), nada muda", () => {
    const flights = [ONIBUS, SEGUNDA, VOLTA];
    const lista = alertasDaPessoa({
      bookings: passagens(flights),
      flights,
      now: AGORA,
      homeCity: null,
      rotina: null,
    });
    expect(lista.map((a) => a.type)).toEqual(["missing_leg"]);
  });
});

describe("onde o aviso aparece", () => {
  const flights = [ONIBUS, SEGUNDA, VOLTA];

  it("no Início, com o caminho para quem voltou por outro meio", () => {
    const [linha] = pendencias({
      alerts: alertas(flights),
      flights,
      credits: [],
      proximoId: null,
      alvos: [],
    });
    expect(linha).toMatchObject({
      tipo: "problema",
      texto: "Duas idas na mesma semana: dom 31/01 e seg 01/02. Cancele a que não for usar.",
      acao: "Ver",
      href: `/app/passagens/${ONIBUS.booking_id}`,
      outroMeio: { qual: "trecho", flightId: SEGUNDA.id, rotulo: "Voltei por outro meio" },
    });
  });

  it("aviso na hora só a até 14 dias (exemplos 9 e 10 de 26/12), uma vez por par de passagens", () => {
    const evento = (now: string) =>
      dueEvents({
        bookings: passagens(flights),
        flights,
        credits: [],
        now,
        homeCity: "Rio de Janeiro",
        rotina: ROTINA,
      }).filter((e) => e.title.startsWith("Duas idas"));
    expect(evento(AGORA)).toEqual([]);
    const [e] = evento("2027-01-17T15:00:00Z");
    expect(e.urgent).toBe(false);
    expect(evento("2027-01-20T15:00:00Z")[0].key).toBe(e.key);
  });
});
