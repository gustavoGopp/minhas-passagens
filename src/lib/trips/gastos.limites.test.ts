// Issue 127: somas de Gastos que nenhum teste conferia, achadas pela mutação
// (docs/piloto-mutacao.md). O comportamento conferido é o do app de hoje.
import { describe, expect, it } from "vitest";
import type { BookingRow, FlightRow } from "./draft";
import {
  averageByRoute,
  creditBalances,
  spendByAirline,
  spendByChannel,
  spendByMonth,
  spendByTag,
} from "./reports";
import type { CreditRow, CreditUseRow } from "./rules";

const compra = (id: string, o: Partial<BookingRow> = {}): BookingRow => ({
  id,
  locator: id,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 10000,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-05",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...o,
});
const trecho = (booking_id: string, rota: string, airline = "G3"): FlightRow => {
  const [origin, destination] = rota.split("-");
  return {
    id: `${booking_id}:${rota}`,
    booking_id,
    airline,
    flight_number: null,
    origin,
    destination,
    departs_at: "2026-12-01T12:00:00.000Z",
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ignore_missing_leg: false,
  };
};
const credito = (id: string, o: Partial<CreditRow> = {}): CreditRow => ({
  id,
  booking_id: null,
  kind: "credit",
  provider: "Azul",
  amount_cents: 5000,
  remaining_cents: null,
  currency: "BRL",
  issued_on: "2026-11-01",
  expires_on: null,
  notes: null,
  ...o,
});

describe("gasto por companhia, canal e motivo", () => {
  it("soma o dinheiro, as milhas e a quantidade, do maior gasto para o menor", () => {
    const linhas = spendByAirline([
      compra("1", { amount_cents: 10000 }),
      compra("2", { airline: "AD", amount_cents: 40000 }),
      compra("3", { amount_cents: 15000 }),
      compra("4", { channel: "miles", amount_cents: null, taxes_cents: 3000, miles: 12000 }),
    ]);
    expect(linhas).toEqual([
      { label: "Azul", cents: 40000, miles: 0, count: 1 },
      { label: "Gol", cents: 28000, miles: 12000, count: 3 },
    ]);
  });

  it("cancelada não conta, nem com milhas", () => {
    expect(
      spendByAirline([
        compra("1", { status: "cancelled" }),
        compra("2", { status: "cancelled", miles: 9000 }),
      ]),
    ).toEqual([]);
  });

  it("outra moeda não entra nos reais; as milhas dela contam", () => {
    expect(spendByAirline([compra("1", { currency: "USD" })])).toEqual([]);
    expect(
      spendByAirline([
        compra("2", { currency: "USD", channel: "miles", taxes_cents: 4000, miles: 30000 }),
      ]),
    ).toEqual([{ label: "Gol", cents: 0, miles: 30000, count: 1 }]);
  });

  it("por canal, com o nome em português", () => {
    expect(
      spendByChannel([
        compra("1", { channel: "agency", amount_cents: 30000 }),
        compra("2", { channel: "airline", amount_cents: 20000 }),
        compra("3", { channel: "miles", taxes_cents: 1000, miles: 5000 }),
        compra("4", { channel: "novo" as BookingRow["channel"], amount_cents: 500 }),
      ]).map((l) => [l.label, l.cents]),
    ).toEqual([
      ["Agência online", 30000],
      ["Site/app da companhia", 20000],
      ["Milhas", 1000],
      // Canal que a tabela não conhece aparece como está gravado.
      ["novo", 500],
    ]);
  });

  it("por motivo: trabalho e pessoal", () => {
    expect(
      spendByTag([
        compra("1", { tag: "work", amount_cents: 7000 }),
        compra("2", { tag: "personal", amount_cents: 2000 }),
      ]).map((l) => [l.label, l.cents]),
    ).toEqual([
      ["Trabalho", 7000],
      ["Pessoal", 2000],
    ]);
  });
});

describe("gasto por mês", () => {
  const uso = (o: Partial<CreditUseRow> = {}): CreditUseRow => ({
    id: "u",
    credit_id: "c",
    booking_id: "1",
    amount_cents: 4000,
    ...o,
  });

  it("compra sem data ou em outra moeda não abre mês nem quebra a tela", () => {
    expect(spendByMonth([compra("1", { purchased_on: null as unknown as string })])).toEqual([]);
    expect(spendByMonth([compra("1", { currency: "USD" })])).toEqual([]);
    // Em outra moeda com milhas, só as milhas contam.
    expect(
      spendByMonth([compra("1", { currency: "USD", amount_cents: 9900, miles: 8000 })])[0],
    ).toMatchObject({ month: "2026-11", cents: 0, miles: 8000 });
  });

  it("reembolso em outra moeda não desconta dos reais; crédito guardado também não", () => {
    const [m] = spendByMonth(
      [compra("1")],
      [credito("r", { kind: "refund", currency: "USD" }), credito("c")],
    );
    expect(m).toMatchObject({ cents: 10000, refundsCents: 0, netCents: 10000 });
  });

  it("crédito usado desconta no mês da compra que ele pagou", () => {
    const [m] = spendByMonth([compra("1")], [credito("c")], [uso()]);
    expect(m).toMatchObject({ month: "2026-11", creditCents: 4000, netCents: 6000 });
  });

  it.each<[string, Partial<BookingRow>, Partial<CreditRow>, Partial<CreditUseRow>]>([
    ["o crédito é de outra moeda", {}, { currency: "USD" }, {}],
    ["o crédito não existe mais", {}, {}, { credit_id: "apagado" }],
    ["a passagem não existe mais", {}, {}, { booking_id: "apagada" }],
    ["a passagem é de outra moeda", { currency: "USD", miles: 1000 }, {}, {}],
  ])("crédito usado não desconta nada quando %s", (_caso, b, c, u) => {
    const linhas = spendByMonth([compra("1", b)], [credito("c", c)], [uso(u)]);
    expect(linhas.map((m) => [m.month, m.creditCents])).toEqual([["2026-11", 0]]);
  });

  it("crédito usado em passagem sem data de compra não vira mês", () => {
    const semData = compra("1", { purchased_on: null as unknown as string });
    expect(spendByMonth([semData], [credito("c")], [uso()])).toEqual([]);
  });
});

describe("preço médio por rota", () => {
  it.each<[string, Partial<BookingRow>]>([
    ["cancelada", { status: "cancelled" }],
    ["comprada com milhas", { channel: "miles", amount_cents: 100, taxes_cents: 100 }],
    ["sem valor", { amount_cents: null }],
    ["em outra moeda", { currency: "USD" }],
  ])("passagem %s fica fora da média", (_caso, o) => {
    expect(averageByRoute([compra("1", o)], [trecho("1", "SDU-CGH")])).toEqual([]);
  });

  it("passagem sem trecho não atrapalha; a rota com mais trechos vem primeiro", () => {
    expect(
      averageByRoute(
        [compra("0"), compra("1"), compra("2", { amount_cents: 20000 }), compra("3")],
        [trecho("1", "CGH-SDU"), trecho("2", "SDU-CGH"), trecho("3", "SDU-CGH")],
      ),
    ).toEqual([
      { route: "SDU→CGH", legs: 2, avgCents: 15000 },
      { route: "CGH→SDU", legs: 1, avgCents: 10000 },
    ]);
  });
});

describe("saldo de créditos", () => {
  const HOJE = "2026-11-10";

  it("vale até o último dia da validade", () => {
    expect(creditBalances([credito("c", { expires_on: HOJE })], HOJE)).toHaveLength(1);
    expect(creditBalances([credito("c", { expires_on: "2026-11-09" })], HOJE)).toEqual([]);
  });

  it("reembolso em dinheiro não é saldo", () => {
    expect(creditBalances([credito("r", { kind: "refund" })], HOJE)).toEqual([]);
  });

  it("soma por fornecedor, do maior para o menor; sem nome, diz que não tem", () => {
    expect(
      creditBalances(
        [
          credito("a", { provider: null, amount_cents: 1000 }),
          credito("b", { provider: "Gol", amount_cents: 3000 }),
          credito("c", { provider: "Gol", amount_cents: 9000, remaining_cents: 4000 }),
        ],
        HOJE,
      ),
    ).toEqual([
      { label: "Gol", cents: 7000, miles: 0, count: 2 },
      { label: "Sem fornecedor", cents: 1000, miles: 0, count: 1 },
    ]);
  });
});
