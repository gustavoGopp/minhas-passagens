import { describe, expect, it } from "vitest";
import type { BookingRow } from "./draft";
import { apoioDoMes, resumoDoAno } from "./gastos";
import { spendByMonth } from "./reports";
import type { CreditRow, CreditUseRow } from "./rules";
import {
  confirmacaoAoApagar,
  creditosParaUsar,
  problemaNoUso,
  valorSugerido,
} from "./uso-de-credito";

// Tabela aprovada pelo dono em 16/12/2026 (issue 124, opção A). O teste nasce
// dela: não altere os resultados esperados sem aprovação dele.
// Regra: o crédito usado é descontado no mês da compra nova, como o reembolso.

const booking = (id: string, over: Partial<BookingRow> = {}): BookingRow => ({
  id,
  locator: null,
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 50000,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-03-03",
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
  ...over,
});

const credito = (over: Partial<CreditRow> = {}): CreditRow => ({
  id: "c",
  booking_id: "a",
  kind: "credit",
  provider: "Gol",
  amount_cents: 50000,
  remaining_cents: 50000,
  currency: "BRL",
  issued_on: "2026-02-05",
  expires_on: null,
  notes: null,
  ...over,
});

const uso = (booking_id: string, amount_cents: number): CreditUseRow => ({
  id: `u-${booking_id}`,
  credit_id: "c",
  booking_id,
  amount_cents,
});

// Janeiro: compra A de R$ 500. Fevereiro: A cancelada, crédito de R$ 500.
const A = booking("a", { purchased_on: "2026-01-10", status: "cancelled" });

const mes = (meses: ReturnType<typeof spendByMonth>, m: string) => meses.find((x) => x.month === m);

describe("compra paga com crédito (tabela da opção A, issue 124)", () => {
  it("B de R$ 500 paga com o crédito: março mostra 0 e o total dá 500", () => {
    const B = booking("b", { amount_cents: 50000 });
    const meses = spendByMonth([A, B], [credito()], [uso("b", 50000)]);
    expect(mes(meses, "2026-01")?.netCents).toBe(50000);
    expect(mes(meses, "2026-02")).toBeUndefined();
    expect(mes(meses, "2026-03")).toMatchObject({ cents: 50000, creditCents: 50000, netCents: 0 });
    expect(resumoDoAno(meses, "2026")?.liquidoCents).toBe(50000);
  });

  it("B de R$ 700 usa o crédito de R$ 500: março mostra 200", () => {
    const B = booking("b", { amount_cents: 70000 });
    const meses = spendByMonth([A, B], [credito()], [uso("b", 50000)]);
    expect(mes(meses, "2026-03")?.netCents).toBe(20000);
    expect(valorSugerido(B, credito(), [])).toBe(50000);
  });

  it("B de R$ 300 usa o crédito de R$ 500: março mostra 0 e o uso sugerido é 300", () => {
    const B = booking("b", { amount_cents: 30000 });
    expect(valorSugerido(B, credito(), [])).toBe(30000);
    const meses = spendByMonth([A, B], [credito({ remaining_cents: 20000 })], [uso("b", 30000)]);
    expect(mes(meses, "2026-03")?.netCents).toBe(0);
  });

  it("crédito que vence sem uso não muda nada", () => {
    const vencido = credito({ expires_on: "2026-06-30" });
    expect(spendByMonth([A], [vencido], [])).toEqual(spendByMonth([A], [], []));
  });

  it("B cancelada depois: o crédito usado continua descontado (não volta sozinho)", () => {
    const B = booking("b", { status: "cancelled" });
    const meses = spendByMonth([A, B], [credito()], [uso("b", 50000)]);
    expect(mes(meses, "2026-03")?.netCents).toBe(0);
  });

  it("a linha do mês diz o crédito usado", () => {
    const B = booking("b", { amount_cents: 70000 });
    const meses = spendByMonth([A, B], [credito()], [uso("b", 50000)]);
    expect(apoioDoMes(mes(meses, "2026-03")!)).toBe(
      "Pago R$\u00a0700,00, menos R$\u00a0500,00 de crédito.",
    );
  });

  it("com reembolso e crédito no mesmo mês, a linha diz os dois", () => {
    const B = booking("b", { amount_cents: 70000 });
    const reembolso = credito({
      id: "r",
      kind: "refund",
      amount_cents: 10000,
      remaining_cents: null,
      issued_on: "2026-03-20",
    });
    const meses = spendByMonth([A, B], [credito(), reembolso], [uso("b", 50000)]);
    expect(apoioDoMes(mes(meses, "2026-03")!)).toBe(
      "Pago R$\u00a0700,00, menos R$\u00a0100,00 de reembolso e R$\u00a0500,00 de crédito.",
    );
    expect(mes(meses, "2026-03")?.netCents).toBe(10000);
  });
});

describe("o que o app recusa ao usar um crédito", () => {
  const B = booking("b", { amount_cents: 50000 });
  const hoje = "2026-03-03";
  const ok = { booking: B, credit: credito(), usos: [], valorCents: 50000, hoje };

  it("uso válido passa", () => {
    expect(problemaNoUso(ok)).toBeNull();
  });

  it.each([
    ["reembolso", { credit: credito({ kind: "refund" }) }, "Reembolso"],
    ["crédito vencido", { credit: credito({ expires_on: "2026-03-02" }) }, "venceu"],
    ["crédito em outra moeda", { credit: credito({ currency: "USD" }) }, "reais"],
    ["passagem em outra moeda", { booking: booking("b", { currency: "USD" }) }, "reais"],
    ["crédito da mesma passagem", { credit: credito({ booking_id: "b" }) }, "mesma passagem"],
    ["passagem sem valor", { booking: booking("b", { amount_cents: null }) }, "valor pago"],
    ["valor zero", { valorCents: 0 }, "Informe"],
    ["acima do saldo", { credit: credito({ remaining_cents: 20000 }), valorCents: 30000 }, "saldo"],
    [
      "acima do valor da passagem",
      { credit: credito({ amount_cents: 90000, remaining_cents: 90000 }), valorCents: 60000 },
      "custou",
    ],
    ["acima do que falta pagar", { usos: [{ ...uso("b", 40000), credit_id: "x" }] }, "custou"],
  ] as const)("recusa %s", (_caso, over, trecho) => {
    expect(problemaNoUso({ ...ok, ...over })).toContain(trecho);
  });

  it("só oferece créditos em reais, válidos, com saldo e de outra passagem", () => {
    const lista = [
      credito({ id: "bom" }),
      credito({ id: "refund", kind: "refund" }),
      credito({ id: "vencido", expires_on: "2026-01-01" }),
      credito({ id: "zerado", remaining_cents: 0 }),
      credito({ id: "dolar", currency: "USD" }),
      credito({ id: "propria", booking_id: "b" }),
    ];
    expect(creditosParaUsar(lista, B, hoje).map((c) => c.id)).toEqual(["bom"]);
  });
});

// Decisão do dono em 17/12 (achado 2 da revisão do PR 165): apagar um crédito que
// já pagou passagem continua permitido, mas a confirmação avisa o que muda em Gastos.
describe("confirmação ao apagar um crédito", () => {
  it("crédito sem uso: a confirmação de sempre", () => {
    expect(
      confirmacaoAoApagar(
        credito(),
        [uso("outro", 100)].map((u) => ({ ...u, credit_id: "x" })),
      ),
    ).toBe("Apagar este registro? Não dá para desfazer.");
  });

  it("crédito usado: avisa que a compra volta a contar inteira", () => {
    expect(confirmacaoAoApagar(credito(), [uso("b", 50000)])).toBe(
      "Este crédito pagou R$\u00a0500,00 de uma passagem. Se apagar, Gastos volta a contar essa passagem inteira. Apagar mesmo? Não dá para desfazer.",
    );
  });

  it("crédito usado em duas passagens: soma e diz quantas", () => {
    expect(confirmacaoAoApagar(credito(), [uso("b", 30000), uso("c", 20000)])).toBe(
      "Este crédito pagou R$\u00a0500,00 de 2 passagens. Se apagar, Gastos volta a contar essas passagens inteiras. Apagar mesmo? Não dá para desfazer.",
    );
  });
});
