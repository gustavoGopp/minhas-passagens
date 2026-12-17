import { describe, expect, it } from "vitest";
import type { ExtractedBooking } from "@/lib/extract/schema";
import {
  draftFromExtraction,
  draftFromRows,
  draftSchema,
  emptyDraft,
  emptyLeg,
  rowsFromDraft,
} from "./draft";
import type { BookingDraft, BookingRow, FlightRow } from "./draft";
import { apoioDoMes, passagensSemValor, resumoDoAno, semValorDoAno } from "./gastos";
import { otherCurrencyTotals, spendByMonth } from "./reports";

// Tabelas aprovadas pelo dono em 16/12/2026 (issues 116 e 120). O teste nasce
// delas: não altere os resultados esperados sem aprovação dele.
// Regra: Gastos conta o mesmo valor que a tela da passagem mostra. Compra com
// dinheiro conta o "Valor pago"; compra com milhas conta as "Taxas".

let n = 0;
const booking = (over: Partial<BookingRow> = {}): BookingRow => ({
  id: `b${++n}`,
  locator: `L${n}`,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: null,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-05",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...over,
});

const doMes = (b: BookingRow) => spendByMonth([b])[0];

// Tabela 1 (issue 116): quanto conta cada passagem.
const TABELA_1: [
  caso: string,
  channel: BookingRow["channel"],
  valor: number | null,
  taxas: number | null,
  conta: number,
][] = [
  ["dinheiro, e-mail de agência", "agency", 18738, 6214, 18738],
  ["dinheiro, sem taxas", "airline", 50000, null, 50000],
  ["dinheiro, só taxas", "airline", null, 6000, 0],
  ["milhas, só taxas", "miles", null, 8990, 8990],
  ["era dinheiro, trocou para milhas", "miles", 50000, 6000, 6000],
];

describe("quanto conta cada passagem (tabela 1, issue 116)", () => {
  it.each(TABELA_1)("%s", (_caso, channel, valor, taxas, conta) => {
    const b = booking({ channel, amount_cents: valor, taxes_cents: taxas, miles: null });
    expect(doMes(b).cents).toBe(conta);
  });

  it("dinheiro com só taxas conta como sem valor", () => {
    expect(doMes(booking({ amount_cents: null, taxes_cents: 6000 })).semValor).toBe(1);
  });

  it("a mesma regra vale para as passagens em outra moeda", () => {
    const b = booking({ currency: "USD", amount_cents: 50000, taxes_cents: 1000 });
    expect(otherCurrencyTotals([b])).toEqual([{ currency: "USD", cents: 50000, count: 1 }]);
  });
});

const extraida: ExtractedBooking = {
  locator: "ABC123",
  airline_code: "G3",
  seller: null,
  channel: "agency",
  total_amount: null,
  currency: "BRL",
  miles: null,
  taxes_amount: null,
  purchased_on: "2026-11-05",
  status: "active",
  flights: [
    {
      airline_code: "G3",
      flight_number: "G3 1000",
      origin_iata: "SDU",
      destination_iata: "CGH",
      departure_local: "2026-12-20T08:00",
      arrival_local: "2026-12-20T09:05",
      passenger: null,
    },
  ],
} as ExtractedBooking;

describe("leitura do e-mail (tabela 1, issue 116)", () => {
  it("compra em dinheiro: o total fica, as taxas não", () => {
    const d = draftFromExtraction(
      { ...extraida, total_amount: 187.38, taxes_amount: 62.14 },
      "email",
    );
    expect(d).toMatchObject({ channel: "agency", amount: "187,38", taxes: "" });
  });

  it("milhas com só o total: o total vai para Taxas e conta 89,90", () => {
    const d = draftFromExtraction(
      { ...extraida, channel: "miles", miles: 10000, total_amount: 89.9 },
      "email",
    );
    expect(d).toMatchObject({ channel: "miles", taxes: "89,90" });
    const { booking: linha } = rowsFromDraft(draftSchema.parse(d));
    expect(doMes(booking(linha)).cents).toBe(8990);
  });
});

const rascunho = (over: Partial<BookingDraft>): BookingDraft => ({
  ...emptyDraft(),
  purchased_on: "2026-11-05",
  legs: [
    {
      ...emptyLeg("G3"),
      origin: "SDU",
      destination: "CGH",
      departure_local: "2026-12-20T08:00",
    },
  ],
  ...over,
});

describe("ao salvar, o campo escondido é gravado vazio (tabela 1, issue 116)", () => {
  it("compra com milhas não guarda o valor pago", () => {
    const d = rascunho({ channel: "miles", miles: "10000", amount: "500,00", taxes: "60,00" });
    const { booking: linha } = rowsFromDraft(draftSchema.parse(d));
    expect(linha).toMatchObject({ amount_cents: null, taxes_cents: 6000 });
  });

  it("compra com dinheiro não guarda as taxas", () => {
    const d = rascunho({ channel: "airline", amount: "500,00", taxes: "60,00" });
    const { booking: linha } = rowsFromDraft(draftSchema.parse(d));
    expect(linha).toMatchObject({ amount_cents: 50000, taxes_cents: null });
  });
});

// Achado da revisão em sessão limpa do PR 164: passagens gravadas antes desta
// mudança podem ter o valor só no campo que o formulário esconde. Abrir e salvar
// não pode apagar esse valor sem aviso.
describe("passagem antiga: abrir e salvar não apaga valor (revisão do PR 164)", () => {
  const abrirESalvar = (over: Partial<BookingRow>) => {
    const b = booking({ id: "11111111-1111-4111-8111-111111111111", ...over });
    const voo: FlightRow = {
      id: "22222222-2222-4222-8222-222222222222",
      booking_id: b.id,
      airline: "G3",
      flight_number: null,
      origin: "SDU",
      destination: "CGH",
      departs_at: "2026-12-20T11:00:00.000Z",
      arrives_at: null,
      passenger: null,
      checkin_done: false,
    };
    const d = draftFromRows(b, [voo]);
    return { d, linha: rowsFromDraft(draftSchema.parse(d)).booking };
  };

  // Decisão do dono em 17/12: o valor antigo fica guardado, fora da soma, até ele
  // preencher as Taxas. Não é copiado para Taxas ao abrir.
  it("milhas com o valor só no Valor pago: Taxas abre vazia e o valor fica gravado, fora da soma", () => {
    const { d, linha } = abrirESalvar({ channel: "miles", miles: 10000, amount_cents: 8990 });
    expect(d.taxes).toBe("");
    expect(linha).toMatchObject({ amount_cents: 8990, taxes_cents: null });
    expect(doMes(booking(linha))).toMatchObject({ cents: 0, semValor: 1 });
  });

  it("trocou para milhas sem taxas: salvar de novo sem mexer continua fora da soma", () => {
    const d = rascunho({ channel: "miles", miles: "10000", amount: "500,00", taxes: "" });
    const primeira = rowsFromDraft(draftSchema.parse(d)).booking;
    const { linha: segunda } = abrirESalvar(primeira);
    expect(segunda).toMatchObject({ amount_cents: 50000, taxes_cents: null });
    expect(doMes(booking(segunda)).cents).toBe(0);
  });

  it("dinheiro com só as taxas: as taxas continuam gravadas, fora da soma", () => {
    const { linha } = abrirESalvar({ channel: "airline", amount_cents: null, taxes_cents: 6000 });
    expect(linha).toMatchObject({ amount_cents: null, taxes_cents: 6000 });
    expect(doMes(booking(linha)).semValor).toBe(1);
  });

  it("trocou para milhas sem preencher as taxas: o valor pago continua gravado, fora da soma", () => {
    const d = rascunho({ channel: "miles", miles: "10000", amount: "500,00", taxes: "" });
    const { booking: linha } = rowsFromDraft(draftSchema.parse(d));
    expect(linha).toMatchObject({ amount_cents: 50000, taxes_cents: null });
    expect(doMes(booking(linha)).cents).toBe(0);
  });
});

// Tabela 2 (issue 120): passagem sem valor.
const TABELA_2: [caso: string, over: Partial<BookingRow>, naSoma: number, semValor: boolean][] = [
  ["dinheiro, valor vazio", { amount_cents: null }, 0, true],
  ["dinheiro, valor 0,00 digitado", { amount_cents: 0 }, 0, false],
  ["milhas, taxas vazias", { channel: "miles", miles: 10000, taxes_cents: null }, 0, true],
  ["cancelada, valor vazio", { amount_cents: null, status: "cancelled" }, 0, true],
  ["em outra moeda", { currency: "USD", amount_cents: 30000 }, 0, false],
];

describe("passagem sem valor (tabela 2, issue 120)", () => {
  it.each(TABELA_2)("%s", (_caso, over, naSoma, semValor) => {
    const b = booking(over);
    const mes = spendByMonth([b])[0];
    expect(mes?.cents ?? 0).toBe(naSoma);
    expect(mes?.semValor ?? 0).toBe(semValor ? 1 : 0);
    expect(passagensSemValor([b], []).map((p) => p.id)).toEqual(semValor ? [b.id] : []);
  });

  it("milhas com taxas vazias continuam somando as milhas", () => {
    const b = booking({ channel: "miles", miles: 10000, taxes_cents: null });
    expect(doMes(b).miles).toBe(10000);
  });

  it("cada mês diz quantas ficaram sem valor", () => {
    const meses = spendByMonth([booking({ amount_cents: 30000 }), booking({ amount_cents: null })]);
    expect(apoioDoMes(meses[0])).toBe("1 sem valor.");
  });

  it("o mês com reembolso diz o pago e as sem valor", () => {
    const meses = spendByMonth(
      [booking({ amount_cents: 30000 }), booking({ amount_cents: null })],
      [
        {
          id: "r",
          booking_id: null,
          kind: "refund",
          provider: null,
          amount_cents: 10000,
          remaining_cents: null,
          currency: "BRL",
          issued_on: "2026-11-20",
          expires_on: null,
          notes: null,
        },
      ],
    );
    expect(apoioDoMes(meses[0])).toBe(
      "Pago R$\u00a0300,00, menos R$\u00a0100,00 de reembolso. 1 sem valor.",
    );
  });

  it("o bloco do ano diz quantas ficam fora da soma", () => {
    const meses = spendByMonth([
      booking({ amount_cents: null, purchased_on: "2026-03-01" }),
      booking({ amount_cents: null, purchased_on: "2026-11-01" }),
      booking({ amount_cents: null, purchased_on: "2026-11-02", status: "cancelled" }),
      booking({ amount_cents: null, purchased_on: "2025-11-02" }),
      booking({ amount_cents: 20000 }),
    ]);
    expect(semValorDoAno(resumoDoAno(meses, "2026"))).toBe(
      "3 passagens sem valor ficam fora da soma.",
    );
    expect(semValorDoAno(resumoDoAno(meses, "2025"))).toBe(
      "1 passagem sem valor fica fora da soma.",
    );
  });

  it("ano sem passagem sem valor: nenhuma frase", () => {
    const meses = spendByMonth([booking({ amount_cents: 20000 })]);
    expect(semValorDoAno(resumoDoAno(meses, "2026"))).toBe("");
  });

  it("a lista diz a rota e a data do primeiro trecho, da compra mais nova para a mais velha", () => {
    const velha = booking({ amount_cents: null, purchased_on: "2026-10-01" });
    const nova = booking({ amount_cents: null, purchased_on: "2026-11-20" });
    const trecho = (b: BookingRow, o: string, d: string, quando: string): FlightRow => ({
      id: `${b.id}-${o}`,
      booking_id: b.id,
      airline: "G3",
      flight_number: null,
      origin: o,
      destination: d,
      departs_at: quando,
      arrives_at: null,
      passenger: null,
      checkin_done: false,
    });
    const lista = passagensSemValor(
      [velha, nova],
      [
        trecho(nova, "CGH", "SDU", "2026-12-21T21:00:00.000Z"),
        trecho(nova, "SDU", "CGH", "2026-12-20T11:00:00.000Z"),
        trecho(velha, "SDU", "CGH", "2026-10-10T11:00:00.000Z"),
      ],
    );
    expect(lista).toEqual([
      { id: nova.id, rota: "SDU → CGH", data: "20/12/2026", companhia: "Gol" },
      { id: velha.id, rota: "SDU → CGH", data: "10/10/2026", companhia: "Gol" },
    ]);
  });
});
