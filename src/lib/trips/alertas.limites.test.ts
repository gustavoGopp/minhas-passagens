// Issue 127: limites e textos dos alertas que nenhum teste conferia. Cada um foi achado pela
// mutação (docs/piloto-mutacao.md): o defeito plantado ali passava sem ninguém notar.
// O comportamento conferido é o do app de hoje; nenhuma regra mudou.
import { describe, expect, it } from "vitest";
import { CHECKIN_RULES, checkinRule, checkinState } from "./checkin";
import type { BookingRow, FlightRow } from "./draft";
import { activeFlights, computeAlerts, semRepetirPassageiro, type CreditRow } from "./rules";

const NOW = "2026-11-02T12:00:00.000Z";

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
  purchased_on: "2026-10-01",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...o,
});

/** Trecho com check-in feito e chegada em branco, a não ser que o teste diga outra coisa. */
const trecho = (
  id: string,
  booking_id: string,
  rota: string,
  departs_at: string,
  o: Partial<FlightRow> = {},
): FlightRow => {
  const [origin, destination] = rota.split("-");
  return {
    id,
    booking_id,
    airline: "G3",
    flight_number: null,
    origin,
    destination,
    departs_at,
    arrives_at: null,
    passenger: null,
    checkin_done: true,
    ignore_missing_leg: false,
    ...o,
  };
};

const credito = (o: Partial<CreditRow> = {}): CreditRow => ({
  id: "c1",
  booking_id: null,
  kind: "credit",
  provider: "Azul",
  amount_cents: 30000,
  remaining_cents: null,
  currency: "BRL",
  issued_on: "2026-06-01",
  expires_on: "2026-11-12",
  notes: null,
  ...o,
});

function alertas(
  flights: FlightRow[],
  o: { now?: string; bookings?: BookingRow[]; credits?: CreditRow[]; homeCity?: string } = {},
) {
  const ids = [...new Set(flights.map((f) => f.booking_id))];
  return computeAlerts({
    bookings: o.bookings ?? ids.map((id) => reserva(id)),
    flights,
    credits: o.credits,
    now: o.now ?? NOW,
    homeCity: o.homeCity,
  });
}
const tipos = (...args: Parameters<typeof alertas>) => alertas(...args).map((a) => a.type);

describe("crédito vencendo", () => {
  const dias = (expires_on: string, now = NOW) =>
    alertas([], { credits: [credito({ expires_on })], now });

  it("do dia de hoje até 30 dias; ontem e daqui a 31 dias não", () => {
    expect(dias("2026-11-01")).toEqual([]);
    expect(dias("2026-11-02")).toHaveLength(1);
    expect(dias("2026-12-02")).toHaveLength(1);
    expect(dias("2026-12-03")).toEqual([]);
  });

  it("até 7 dias é urgente; com 8, não", () => {
    expect(dias("2026-11-09")[0].severity).toBe("high");
    expect(dias("2026-11-10")[0].severity).toBe("medium");
  });

  it("conta dias de calendário, a qualquer hora do dia", () => {
    expect(dias("2026-11-05", "2026-11-02T03:10:00.000Z")[0].title).toBe("Crédito vence em 3 dias");
    expect(dias("2026-11-05", "2026-11-02T20:50:00.000Z")[0].title).toBe("Crédito vence em 3 dias");
  });

  it("depois das 21h de Brasília, hoje ainda é hoje", () => {
    // 02/11 às 23h em Brasília já é 03/11 no horário do servidor.
    const noite = "2026-11-03T02:00:00.000Z";
    expect(dias("2026-11-05", noite)[0].title).toBe("Crédito vence em 3 dias");
    expect(dias("2026-11-02", noite)).toHaveLength(1);
  });

  it("um dia vai no singular; o texto diz de quem é e até quando vale", () => {
    expect(dias("2026-11-03")).toEqual([
      {
        key: "credit:c1",
        type: "credit_expiring",
        severity: "high",
        title: "Crédito vence em 1 dia",
        detail: "Azul · validade 03/11/2026.",
        flightIds: [],
        bookingIds: [],
      },
    ]);
  });

  it("sem fornecedor, o texto diz só Crédito; com passagem ligada, o alerta aponta para ela", () => {
    const [a] = alertas([], { credits: [credito({ provider: null, booking_id: "b9" })] });
    expect(a.detail).toBe("Crédito · validade 12/11/2026.");
    expect(a.bookingIds).toEqual(["b9"]);
  });

  it.each<[string, Partial<CreditRow>]>([
    ["reembolso em dinheiro não vence", { kind: "refund" }],
    ["sem validade", { expires_on: null }],
    ["todo usado", { remaining_cents: 0 }],
    ["valor zero, sem saldo informado", { amount_cents: 0 }],
  ])("%s: nenhum alerta", (_caso, o) => {
    expect(alertas([], { credits: [credito(o)] })).toEqual([]);
  });

  it("usado em parte ainda avisa", () => {
    expect(alertas([], { credits: [credito({ remaining_cents: 1 })] })).toHaveLength(1);
  });
});

describe("check-in", () => {
  // Gol abre 48 h antes: às 12h de 04/11 faltam exatas 48 h para este voo.
  const voo = (departs_at: string) =>
    trecho("a", "1", "SDU-CGH", departs_at, { checkin_done: false });

  it("abre na hora exata, fecha uma hora antes, e as últimas 24 horas são urgentes", () => {
    const f = { airline: "G3", departs_at: "2026-11-10T12:00:00.000Z", checkin_done: false };
    expect(checkinState(f, "2026-11-08T11:59:59.000Z").state).toBe("not_open");
    expect(checkinState(f, "2026-11-08T12:00:00.000Z")).toMatchObject({
      state: "open",
      urgent: false,
    });
    expect(checkinState(f, "2026-11-09T12:00:00.000Z")).toMatchObject({ urgent: true });
    expect(checkinState(f, "2026-11-10T10:59:59.000Z").state).toBe("open");
    expect(checkinState(f, "2026-11-10T11:00:00.000Z").state).toBe("closed");
  });

  it("companhia fora da tabela: abre 24 horas antes, fecha uma hora antes, sem link", () => {
    expect(checkinRule("ZZ")).toEqual({
      opensHoursBefore: 24,
      closesMinutesBefore: 60,
      url: null,
    });
  });

  it("cada companhia da tabela leva ao check-in dela", () => {
    const site = (c: string) => new URL(CHECKIN_RULES[c].url!).host;
    expect([site("AD"), site("G3"), site("LA")]).toEqual([
      "www.voeazul.com.br",
      "www.voegol.com.br",
      "www.latamairlines.com",
    ]);
  });

  it("o alerta diz a rota e quanto falta, e aponta para a passagem", () => {
    expect(alertas([voo("2026-11-04T10:00:00.000Z")])).toEqual([
      {
        key: "checkin:a",
        type: "checkin",
        severity: "medium",
        title: "Check-in aberto: SDU→CGH",
        detail: "O check-in online já está disponível.",
        flightIds: ["a"],
        bookingIds: ["1"],
      },
    ]);
    expect(alertas([voo("2026-11-03T10:00:00.000Z")])[0]).toMatchObject({
      severity: "high",
      detail: "Faltam menos de 24 horas para o voo.",
    });
  });
});

describe("dois voos seguidos", () => {
  const ate = (chegada: string) => ({ arrives_at: chegada });
  const primeiro = (chegada: string) =>
    trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z", ate(chegada));

  it("conflito: diz as duas rotas e vem como urgente", () => {
    const b = trecho("b", "2", "SDU-BSB", "2026-11-16T09:30:00.000Z");
    expect(alertas([primeiro("2026-11-16T10:00:00.000Z"), b])).toEqual([
      {
        key: "conflict:a:b",
        type: "conflict",
        severity: "high",
        title: "Conflito de horário: SDU→CGH e SDU→BSB",
        detail: "Os dois voos se sobrepõem.",
        flightIds: ["a", "b"],
        bookingIds: ["1", "2"],
      },
    ]);
  });

  it("sair no minuto da chegada é conexão curta, não conflito", () => {
    const b = trecho("b", "2", "CGH-POA", "2026-11-16T10:00:00.000Z");
    const [a] = alertas([primeiro("2026-11-16T10:00:00.000Z"), b]);
    expect(a).toEqual({
      key: "tight:a:b",
      type: "tight_connection",
      severity: "high",
      title: "Conexão curta em CGH",
      detail: "Só 0 min entre a chegada e a próxima partida.",
      flightIds: ["a", "b"],
      bookingIds: ["1", "2"],
    });
  });

  it("59 minutos é conexão curta; 60, não", () => {
    const b = trecho("b", "2", "CGH-POA", "2026-11-16T11:00:00.000Z");
    expect(alertas([primeiro("2026-11-16T10:01:00.000Z"), b])[0].detail).toBe(
      "Só 59 min entre a chegada e a próxima partida.",
    );
    expect(alertas([primeiro("2026-11-16T10:00:00.000Z"), b])).toEqual([]);
  });

  it("conexão curta só vale quando o próximo voo sai de onde o primeiro chega", () => {
    const b = trecho("b", "2", "GRU-POA", "2026-11-16T10:30:00.000Z");
    expect(tipos([primeiro("2026-11-16T10:00:00.000Z"), b])).toEqual(["missing_leg"]);
  });

  it("sem hora de chegada, a duração suposta é de 1h10", () => {
    const a = trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z");
    const b = (hora: string) => trecho("b", "2", "CGH-POA", `2026-11-16T${hora}:00.000Z`);
    expect(tipos([a, b("10:09")])).toEqual(["conflict"]);
    expect(tipos([a, b("10:10")])).toEqual(["tight_connection"]);
  });

  it("na mesma passagem, sem hora de chegada, a conexão rápida não vira conflito", () => {
    const a = (o = {}) => trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z", o);
    const b = (rota: string) => trecho("b", "1", rota, "2026-11-16T09:50:00.000Z");
    expect(alertas([a(), b("CGH-POA")])).toEqual([]);
    // Com a chegada informada, a sobreposição é de verdade.
    expect(tipos([a(ate("2026-11-16T10:00:00.000Z")), b("CGH-POA")])).toEqual(["conflict"]);
    // E sair de outro aeroporto não é conexão.
    expect(tipos([a(), b("SDU-BSB")])).toEqual(["conflict"]);
  });

  it("depois que os dois voos terminaram, não há mais o que avisar", () => {
    const a = trecho("a", "1", "SDU-CGH", "2026-11-01T09:00:00.000Z");
    const b = trecho("b", "2", "GRU-SDU", "2026-11-01T20:00:00.000Z");
    expect(alertas([a, b], { now: "2026-11-01T21:00:00.000Z" })).toHaveLength(1);
    expect(alertas([a, b], { now: "2026-11-01T21:11:00.000Z" })).toEqual([]);
  });

  it("trecho faltando: até 30 dias entre a chegada e a próxima partida, com a data no texto", () => {
    const a = primeiro("2026-11-16T10:00:00.000Z");
    const b = (dia: string) => trecho("b", "2", "GRU-SDU", dia);
    expect(alertas([a, b("2026-12-16T10:00:00.000Z")])).toEqual([
      {
        key: "missing:a:b",
        type: "missing_leg",
        severity: "medium",
        title: "Trecho faltando: CGH → GRU",
        detail: "Você chega em CGH e o próximo voo sai de GRU (16/12/2026).",
        flightIds: ["a", "b"],
        bookingIds: ["1", "2"],
      },
    ]);
    expect(alertas([a, b("2026-12-16T10:01:00.000Z")])).toEqual([]);
  });

  it("ônibus e voo no mesmo dia só ganham o recado próprio se fazem a mesma rota no mesmo dia", () => {
    const onibus = (rota: string, dia: string) =>
      trecho("a", "1", rota, dia, { airline: "BUS", arrives_at: "2026-11-16T15:30:00.000Z" });
    const voo = trecho("b", "2", "SDU-CGH", "2026-11-16T12:00:00.000Z");
    expect(tipos([onibus("SDU-CGH", "2026-11-16T09:00:00.000Z"), voo])).toEqual(["bus_and_flight"]);
    expect(tipos([onibus("SDU-BSB", "2026-11-16T09:00:00.000Z"), voo])).toEqual(["conflict"]);
    // Na véspera, à noite: a viagem atravessa a hora do voo.
    expect(tipos([onibus("SDU-CGH", "2026-11-16T02:00:00.000Z"), voo])).toEqual(["conflict"]);
  });
});

describe("volta não comprada", () => {
  const casa = { homeCity: "Rio de Janeiro" };
  const ida = (dia: string, o: Partial<FlightRow> = {}) => trecho("a", "1", "SDU-CGH", dia, o);

  it("do minuto da partida até 45 dias antes", () => {
    expect(tipos([ida("2026-11-02T12:00:00.000Z")], casa)).toEqual(["missing_return"]);
    expect(tipos([ida("2026-11-02T11:59:00.000Z")], casa)).toEqual([]);
    expect(tipos([ida("2026-12-17T12:00:00.000Z")], casa)).toEqual(["missing_return"]);
    expect(tipos([ida("2026-12-17T12:01:00.000Z")], casa)).toEqual([]);
  });

  it("não é urgente, e aponta para a ida", () => {
    expect(alertas([ida("2026-11-16T12:00:00.000Z")], casa)[0]).toMatchObject({
      key: "return:a",
      severity: "medium",
      flightIds: ["a"],
      bookingIds: ["1"],
    });
  });

  it("próximo voo mais de 30 dias depois, de outra cidade para outra: falta a volta", () => {
    const depois = (rota: string, o = {}) => trecho("b", "2", rota, "2026-12-28T12:00:00.000Z", o);
    const a = ida("2026-11-16T12:00:00.000Z");
    expect(tipos([a, depois("BSB-POA")], casa)).toEqual(["missing_return"]);
    // Sai de São Paulo, chega ao Rio, ou a pessoa já disse que vai por outro meio.
    expect(tipos([a, depois("CGH-POA")], casa)).toEqual([]);
    expect(tipos([a, depois("BSB-GIG")], casa)).toEqual([]);
    expect(tipos([a, depois("BSB-POA", { ignore_missing_leg: true })], casa)).toEqual([]);
  });

  it("aeroporto que o app não conhece não gera cobrança nem erro", () => {
    expect(tipos([trecho("a", "1", "SDU-QQQ", "2026-11-16T12:00:00.000Z")], casa)).toEqual([]);
    const a = ida("2026-11-16T12:00:00.000Z");
    const b = trecho("b", "2", "QQQ-QQX", "2026-12-28T12:00:00.000Z");
    expect(tipos([a, b], casa)).toContain("missing_return");
  });
});

describe("data a conferir", () => {
  const comprada = (purchased_on: string | null) => ({
    bookings: [reserva("1", { purchased_on })],
  });

  it("voo no dia da compra está certo; voo na véspera pede conferência", () => {
    const f = trecho("a", "1", "SDU-CGH", "2026-11-10T12:00:00.000Z");
    expect(alertas([f], comprada("2026-11-10"))).toEqual([]);
    expect(alertas([f], comprada("2026-11-11"))).toEqual([
      {
        key: "checkdate:a:2026-11-10T12:00:00.000Z:2026-11-11",
        type: "check_date",
        severity: "medium",
        title: "Confira a data: SDU→CGH",
        detail:
          "O voo (10/11/2026) está antes da compra (11/11/2026). O ano pode estar errado: edite a passagem ou apague se não for sua.",
        flightIds: ["a"],
        bookingIds: ["1"],
      },
    ]);
  });

  it("sem data de compra não há o que comparar", () => {
    const f = trecho("a", "1", "SDU-CGH", "2026-11-10T12:00:00.000Z");
    expect(alertas([f], comprada(null))).toEqual([]);
  });
});

describe("compra repetida", () => {
  const dupla = (dia: string, o: Partial<FlightRow> = {}) => [
    trecho("a", "1", "SDU-CGH", `${dia}T09:00:00.000Z`, o),
    trecho("b", "2", "SDU-CGH", `${dia}T20:00:00.000Z`, o),
  ];
  const vindas = (a: BookingRow["source"], b: BookingRow["source"]) => [
    reserva("1", { source: a }),
    reserva("2", { source: b }),
  ];
  const daRepetida = (...args: Parameters<typeof alertas>) =>
    alertas(...args).filter((a) => a.type === "duplicate");

  it("dois voos: diz quantas reservas e em que dia, como urgente", () => {
    expect(daRepetida(dupla("2026-11-16"))).toEqual([
      {
        key: "dup:SDU→CGH|2026-11-16",
        type: "duplicate",
        severity: "high",
        title: "Possível compra duplicada: SDU→CGH",
        detail: "2 reservas diferentes para 16/11/2026.",
        flightIds: ["a", "b"],
        bookingIds: ["1", "2"],
      },
    ]);
  });

  it("dois ônibus: a mesma regra, com chave própria", () => {
    const [a, ...resto] = daRepetida(dupla("2026-11-16", { airline: "BUS" }));
    expect(resto).toEqual([]);
    expect(a.key).toBe("dup:SDU→CGH|2026-11-16|onibus");
  });

  it("os dois já passaram: só se as duas vieram do e-mail", () => {
    const passadas = dupla("2026-10-20");
    expect(daRepetida(passadas, { bookings: vindas("email", "email") })).toHaveLength(1);
    expect(daRepetida(passadas, { bookings: vindas("email", "manual") })).toEqual([]);
    expect(daRepetida(passadas, { bookings: vindas("manual", "manual") })).toEqual([]);
  });

  it("um já saiu e o outro não: avisa, se o que saiu veio do e-mail", () => {
    const hoje = dupla("2026-11-02"); // agora são 12h: o das 9h já chegou, o das 20h não saiu
    expect(daRepetida(hoje, { bookings: vindas("email", "manual") })).toHaveLength(1);
    expect(daRepetida(hoje, { bookings: vindas("manual", "email") })).toEqual([]);
  });

  it("ônibus e voo no mesmo dia: diz a rota e o dia, enquanto nenhum dos dois saiu", () => {
    const par = [
      trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z", { airline: "BUS" }),
      trecho("b", "2", "SDU-CGH", "2026-11-16T20:00:00.000Z"),
    ];
    expect(alertas(par)).toEqual([
      {
        key: "bus:SDU→CGH|2026-11-16",
        type: "bus_and_flight",
        severity: "medium",
        title: "Ônibus e voo no mesmo dia: SDU→CGH, 16/11/2026",
        detail: "Você tem ônibus e voo nesse dia. Cancele o que não for usar.",
        flightIds: ["a", "b"],
        bookingIds: ["1", "2"],
      },
    ]);
    // Na hora da partida do primeiro ainda dá; um minuto depois, não.
    expect(tipos(par, { now: "2026-11-16T09:00:00.000Z" })).toEqual(["bus_and_flight"]);
    expect(tipos(par, { now: "2026-11-16T09:01:00.000Z" })).toEqual([]);
  });
});

describe("a lista de alertas", () => {
  it("os urgentes vêm primeiro", () => {
    const f = trecho("a", "1", "SDU-CGH", "2026-11-04T10:00:00.000Z", { checkin_done: false });
    const r = alertas([f], { credits: [credito({ expires_on: "2026-11-03" })] });
    expect(r.map((a) => [a.type, a.severity])).toEqual([
      ["credit_expiring", "high"],
      ["checkin", "medium"],
    ]);
  });

  it("a ordem em que os voos vêm do banco não muda o resultado", () => {
    const a = trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z");
    const b = trecho("b", "2", "CGH-SDU", "2026-11-19T20:00:00.000Z");
    expect(alertas([b, a])).toEqual([]);
  });

  it("só contam trechos de passagem ativa, em ordem de partida; trecho órfão é ignorado", () => {
    const fs = [
      trecho("b", "1", "CGH-SDU", "2026-11-19T20:00:00.000Z"),
      trecho("a", "1", "SDU-CGH", "2026-11-16T09:00:00.000Z"),
      trecho("c", "2", "SDU-CGH", "2026-11-17T09:00:00.000Z"),
      trecho("d", "sem-passagem", "SDU-CGH", "2026-11-18T09:00:00.000Z"),
    ];
    const reservas = new Map([
      ["1", reserva("1")],
      ["2", reserva("2", { status: "cancelled" })],
    ]);
    expect(activeFlights(fs, reservas).map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("duas pessoas no mesmo voo: 'por outro meio' marcado para uma vale para as duas", () => {
    const f = (id: string, marcado: boolean) =>
      trecho(id, "1", "SDU-CGH", "2026-11-16T09:00:00.000Z", {
        ignore_missing_leg: marcado,
        ignore_missing_return: marcado,
      });
    const marcas = (a: boolean, b: boolean) =>
      semRepetirPassageiro([f("a", a), f("b", b)]).map((x) => [
        x.id,
        x.ignore_missing_leg,
        x.ignore_missing_return,
      ]);
    expect(marcas(true, false)).toEqual([["a", true, true]]);
    expect(marcas(false, true)).toEqual([["a", true, true]]);
    expect(marcas(false, false)).toEqual([["a", false, false]]);
  });
});
