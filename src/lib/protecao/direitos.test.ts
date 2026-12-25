// "Quando a companhia cancela ou muda": linhas 12 a 17 da tabela aprovada pelo dono em
// 24/12/2026 (https://claude.ai/artifact/WQBBbZFELbeN1PxNGx3LED). Regras da Resolução 400 da
// ANAC, arts. 12, 21, 27 e 28. Mudar um exemplo pede aprovação dele. 14/01/2027 é quinta.
import { describe, expect, it } from "vitest";
import type { Offer } from "@/lib/prices/types";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { localToUtc } from "@/lib/trips/time";
import { ajudaDoVoo, direitoNaMudanca, type Caso } from "./direitos";
import { escolherVoos } from "./proximos-voos";

const em = (local: string) => localToUtc(local, "America/Sao_Paulo");
const VOO: FlightRow = {
  id: "f1",
  booking_id: "b1",
  airline: "G3",
  flight_number: "G3 1234",
  origin: "CGH",
  destination: "SDU",
  departs_at: em("2027-01-14T19:00"),
  arrives_at: em("2027-01-14T20:05"),
  passenger: null,
  checkin_done: false,
};
const PASSAGEM = { locator: "ABC123", channel: "airline", seller: null } as BookingRow;
const ajuda = (
  caso: Caso,
  agora: string,
  voo: Partial<FlightRow> = {},
  passagem: Partial<BookingRow> = {},
) =>
  ajudaDoVoo({
    caso,
    voo: { ...VOO, ...voo },
    passagem: { ...PASSAGEM, ...passagem },
    now: em(agora),
  });

describe("linha 12: cancelado no dia", () => {
  it("as três saídas e o pedido pronto", () => {
    const a = ajuda({ tipo: "cancelado" }, "2027-01-14T17:00");
    expect(a.saidas).toEqual([
      "Outro voo, sem pagar nada, desta ou de outra companhia",
      "Todo o dinheiro de volta",
      "Outro transporte, por conta da companhia",
    ]);
    expect(a.pedido).toBe(
      "Meu voo de hoje, 19h, de Congonhas para o Santos Dumont, foi cancelado. Reserva ABC123. Peço lugar no próximo voo disponível, seu ou de outra companhia, sem custo, como dizem os artigos 21 e 28 da Resolução 400 da ANAC.",
    );
  });

  it("sem código, o pedido não inventa um", () => {
    expect(
      ajuda({ tipo: "cancelado" }, "2027-01-14T17:00", {}, { locator: null }).pedido,
    ).toContain("foi cancelado. Peço lugar");
  });

  it("comprada em agência: o voo novo é com a companhia; o dinheiro, com quem vendeu", () => {
    const a = ajuda(
      { tipo: "cancelado" },
      "2027-01-14T17:00",
      {},
      { channel: "agency", seller: "Decolar" },
    );
    expect(a.notas).toContain("O dinheiro de volta você pede a quem vendeu (Decolar).");
  });
});

describe("linhas 12 e 13: os próximos voos", () => {
  const oferta = (date: string, time: string, airline = "G3"): Offer => ({
    date,
    time,
    airline,
    flightNumber: null,
    origin: "CGH",
    destination: "SDU",
    priceCents: 50000,
    currency: "BRL",
    transfers: 0,
    durationMin: 65,
    foundAt: "",
    bookingUrl: null,
  });
  const hoje = (...horas: string[]) => horas.map((h) => oferta("2027-01-14", h));

  it("até 3, em ordem, sem o cancelado nem o que sai em menos de 1 hora", () => {
    const ofertas = hoje("21:15", "17:40", "19:00", "20:40", "22:00", "21:50");
    expect(escolherVoos(ofertas, VOO, em("2027-01-14T17:00")).map((o) => o.time)).toEqual([
      "20:40",
      "21:15",
      "21:50",
    ]);
  });

  it("o voo de outra companhia na mesma hora do cancelado serve", () => {
    const ofertas = [oferta("2027-01-14", "19:00", "LA")];
    expect(escolherVoos(ofertas, VOO, em("2027-01-14T17:00"))).toHaveLength(1);
  });

  it("linha 13: a espera dá direito a comida e, com pernoite, a hotel", () => {
    expect(ajuda({ tipo: "cancelado" }, "2027-01-14T21:00").espera).toEqual([
      "Mais de 2 horas de espera: comida.",
      "Mais de 4 horas, tendo de passar a noite: hotel e transporte. Se você mora na cidade, pode ser só o transporte para casa.",
    ]);
  });
});

describe("linha 14: atraso", () => {
  it("mais de 4 horas: a mesma ajuda do cancelamento", () => {
    const a = ajuda({ tipo: "atrasado", minutos: 241 }, "2027-01-14T18:00");
    expect(a.saidas).toHaveLength(3);
    expect(a.pedido).toContain("está com mais de 4 horas de atraso.");
  });
  it("4 horas ou menos: só a comida", () => {
    const a = ajuda({ tipo: "atrasado", minutos: 240 }, "2027-01-14T18:00");
    expect(a.saidas).toEqual([]);
    expect(a.pedido).toBeNull();
    expect(a.espera).toEqual(["Mais de 2 horas de espera: comida."]);
  });
});

describe("linhas 15 e 16: mudança avisada por e-mail", () => {
  const muda = (depois: string, avisado = "2027-01-04T10:00", chega?: [string, string]) =>
    direitoNaMudanca({
      saiAntes: em("2027-01-14T19:00"),
      saiDepois: em(`2027-01-14T${depois}`),
      chegaAntes: chega ? em(`2027-01-14T${chega[0]}`) : null,
      chegaDepois: chega ? em(`2027-01-14T${chega[1]}`) : null,
      avisadoEm: em(avisado),
      internacional: false,
    });

  it("linha 15: de 19h para 19h40, pode pedir outro voo ou o dinheiro", () => {
    expect(muda("19:40")).toBe("mudou-muito");
    expect(muda("18:20")).toBe("mudou-muito");
  });
  it("linha 16: de 19h para 19h30 não passa de 30 minutos", () => {
    expect(muda("19:30")).toBeNull();
    expect(muda("19:31")).toBe("mudou-muito");
  });
  it("linha 16: avisado com menos de 72 horas, vale até mudança pequena", () => {
    expect(muda("19:10", "2027-01-11T19:01")).toBe("avisou-tarde");
    expect(muda("19:10", "2027-01-11T19:00")).toBeNull();
    expect(muda("19:00", "2027-01-14T10:00")).toBeNull();
  });
  it("a chegada também conta", () => {
    expect(muda("19:10", undefined, ["20:05", "20:40"])).toBe("mudou-muito");
  });
  it("em voo internacional são 60 minutos", () => {
    const base = {
      saiAntes: em("2027-01-14T19:00"),
      chegaAntes: null,
      chegaDepois: null,
      avisadoEm: em("2027-01-04T10:00"),
      internacional: true,
    };
    expect(direitoNaMudanca({ ...base, saiDepois: em("2027-01-14T20:00") })).toBeNull();
    expect(direitoNaMudanca({ ...base, saiDepois: em("2027-01-14T20:01") })).toBe("mudou-muito");
  });
  it("linha 15: o pedido da mudança", () => {
    const a = ajuda({ tipo: "mudou", para: em("2027-01-14T19:40") }, "2027-01-04T12:00");
    expect(a.saidas).toEqual(["Outro voo, sem pagar nada", "Todo o dinheiro de volta"]);
    expect(a.pedido).toBe(
      "Meu voo de 14/01, 19h, de Congonhas para o Santos Dumont, mudou para 14/01, 19h40. Reserva ABC123. O novo horário não me serve. Peço outro voo, sem custo, ou a devolução de tudo o que paguei, como diz o artigo 12 da Resolução 400 da ANAC.",
    );
  });
  it("linha 15: cancelado dias antes: a escolha depende do voo que derem no lugar", () => {
    const a = ajuda({ tipo: "cancelado" }, "2027-01-04T12:00");
    expect(a.saidas).toEqual(["Outro voo, sem pagar nada", "Todo o dinheiro de volta"]);
    expect(a.notas[0]).toBe("Vale se não derem outro voo ou se o novo mudar mais de 30 minutos.");
    expect(a.pedido).toContain("artigo 12");
  });
  it("cancelado com menos de 72 horas: a escolha é sempre dele", () => {
    expect(ajuda({ tipo: "cancelado" }, "2027-01-12T12:00").notas).toEqual([]);
  });
});

it("linha 17: ônibus: só falar com quem vendeu", () => {
  const a = ajuda(
    { tipo: "cancelado" },
    "2027-01-14T17:00",
    { airline: "BUS" },
    { seller: "Buser" },
  );
  expect(a).toMatchObject({ saidas: [], espera: [], pedido: null });
  expect(a.notas).toEqual([
    "Fale com quem vendeu (Buser). As regras de voo cancelado são só para avião.",
  ]);
});

describe("achados da auditoria de 25/12", () => {
  it("voo de 0h30 cancelado às 22h da véspera tem as três saídas, comida e hotel", () => {
    const voo = { ...VOO, departs_at: em("2027-01-15T00:30") };
    const a = ajudaDoVoo({
      caso: { tipo: "cancelado" },
      voo,
      passagem: { locator: null, channel: "airline", seller: null },
      now: em("2027-01-14T22:00"),
    });
    expect(a.saidas).toHaveLength(3);
    expect(a.espera).toHaveLength(2);
    expect(a.pedido).toContain("artigos 21 e 28");
  });
  it("cancelado dias antes: os voos mais perto do horário perdido, em ordem", () => {
    const o = (time: string) => ({
      date: "2027-01-14",
      time,
      origin: "CGH",
      destination: "SDU",
      airline: "G3",
      flightNumber: null,
      priceCents: 1,
      currency: "BRL",
      transfers: 0,
      durationMin: 60,
      foundAt: null,
    });
    const ofertas = ["06:00", "07:00", "08:00", "17:30", "20:40", "21:30"].map(o);
    expect(
      escolherVoos(
        ofertas,
        { ...VOO, departs_at: em("2027-01-14T19:00") },
        em("2027-01-04T10:00"),
      ).map((x) => x.time),
    ).toEqual(["17:30", "20:40", "21:30"]);
  });
});
