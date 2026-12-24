// Regra 4 da quinta entrega (PROPOSTA em 24/12/2026, à espera do sim do dono): o voucher da
// companhia aparece em Créditos, para ele confirmar. O texto imita um e-mail real da Azul,
// com números inventados.
import { describe, expect, it } from "vitest";
import type { CreditRow } from "@/lib/trips/rules";
import { classify, corpoFalaDoVoo, headerDecision } from "./prefilter";
import { lerVouchers, paraConfirmar, voucherGuardado, type Voucher } from "./voucher";

const EMAIL = `Olá, Ana
 Seu novo voucher já está
disponível para uso!
 Seus vouchers ficarão vinculados à sua conta TudoAzul e poderão ser usados como desconto em sua próxima passagem Azul.
 Valor: R$ 200,00
 Nº do voucher: 100000000000000001
 Código da Reserva: TESTE1
 Passageiro: Ana Teste
Com o recebimento desse voucher, consideramos a sua confirmação à plena quitação.
 *Voucher de desconto válido na compra de passagem aérea da Azul na tarifa regular. Data máxima para utilizar na compra da viagem (ida e volta): 16/03/2027. O voo estará sujeito à disponibilidade.`;
const ler = (texto = EMAIL, de = "Azul <noreply@voeazul-news.com.br>") =>
  lerVouchers({ de, texto, recebidoEm: "2026-12-14T01:37:28Z" });
const VOUCHER: Voucher = {
  companhia: "Azul",
  numero: "100000000000000001",
  valorCents: 20000,
  emitidoEm: "2026-12-13",
  validade: "2027-03-16",
  reserva: "TESTE1",
};

describe("leitura do voucher, sem IA", () => {
  it("lê valor, número, validade e reserva; a data é a de Brasília", () => {
    expect(ler()).toEqual([VOUCHER]);
  });

  it("o e-mail só do voucher não fala de voo mudado: não gasta leitura com IA", () => {
    expect(corpoFalaDoVoo(EMAIL)).toBe(false);
  });

  it("sem validade no texto → voucher sem validade; data que não existe → também", () => {
    expect(ler(EMAIL.replace("16/03/2027", "em breve"))[0].validade).toBeNull();
    expect(ler(EMAIL.replace("16/03/2027", "31/02/2027"))[0].validade).toBeNull();
  });

  it("dois vouchers no mesmo e-mail → os dois, cada um com o seu valor", () => {
    const dois = EMAIL.replace(
      " Código da Reserva",
      " Valor: R$ 1.050,00\n Nº do voucher: 100000000000000002\n Código da Reserva",
    );
    expect(ler(dois).map((v) => [v.numero, v.valorCents])).toEqual([
      ["100000000000000001", 20000],
      ["100000000000000002", 105000],
    ]);
  });

  it.each([
    ["promessa de voucher num e-mail de mudança", "receberá um voucher no valor de R$ 200,00"],
    ["voucher de viagem da agência", "Esse é seu voucher. Reserva 123456789012. Total R$ 500,00"],
    ["valor zero", EMAIL.replace("200,00", "0,00")],
    ["valor ilegível", EMAIL.replace("200,00", "2,0,0")],
  ])("%s → não é voucher", (_, texto) => expect(ler(texto)).toEqual([]));

  it("remetente que não é companhia aérea → não é voucher", () => {
    expect(ler(EMAIL, "Azul <noreply@voeazul.example.com>")).toEqual([]);
    expect(ler(EMAIL, "Decolar <noreply@decolar.com>")).toEqual([]);
  });

  it("o que está guardado é conferido ao ler; passagem não é voucher", () => {
    expect(voucherGuardado({ voucher: VOUCHER })).toEqual(VOUCHER);
    expect(voucherGuardado({ locator: "TESTE1", legs: [] })).toBeNull();
    expect(voucherGuardado({ voucher: { ...VOUCHER, valorCents: "200" } })).toBeNull();
  });
});

describe("o que aparece para confirmar", () => {
  const credito = (campos: Partial<CreditRow>): CreditRow => ({
    id: "c1",
    booking_id: null,
    kind: "credit",
    provider: "Azul",
    amount_cents: 20000,
    remaining_cents: 20000,
    currency: "BRL",
    issued_on: "2026-12-24",
    expires_on: "2027-03-16",
    notes: null,
    ...campos,
  });
  const lista = [{ id: "e1", messageId: "m1", voucher: VOUCHER }];
  const HOJE = "2026-12-24";

  it("voucher válido e fora de Créditos → aparece", () => {
    expect(paraConfirmar(lista, [], HOJE)).toHaveLength(1);
    expect(paraConfirmar(lista, [credito({ amount_cents: 5000 })], HOJE)).toHaveLength(1);
  });

  it("já registrado à mão (mesma companhia, valor e validade) ou pelo número → não aparece", () => {
    expect(paraConfirmar(lista, [credito({})], HOJE)).toEqual([]);
    const peloNumero = credito({
      provider: null,
      amount_cents: 1,
      notes: `Voucher ${VOUCHER.numero}`,
    });
    expect(paraConfirmar(lista, [peloNumero], HOJE)).toEqual([]);
  });

  it("dois vouchers iguais, com números diferentes: guardar o primeiro não esconde o segundo", () => {
    const outro = { id: "e2", messageId: "m2", voucher: { ...VOUCHER, numero: "2".repeat(18) } };
    const guardado = credito({ notes: `Voucher ${VOUCHER.numero}.` });
    expect(paraConfirmar([...lista, outro], [guardado], HOJE).map((v) => v.id)).toEqual(["e2"]);
  });

  it("vencido → não aparece; no último dia, aparece; o mesmo número em dois e-mails, uma vez", () => {
    expect(paraConfirmar(lista, [], "2027-03-17")).toEqual([]);
    expect(paraConfirmar(lista, [], "2027-03-16")).toHaveLength(1);
    expect(paraConfirmar([...lista, { ...lista[0], id: "e2" }], [], HOJE)).toHaveLength(1);
  });
});

describe("os assuntos reais da Azul passam no filtro", () => {
  const de = "Azul <noreply@voeazul-news.com.br>";
  const passa = (subject: string) => headerDecision({ from: de, subject, listUnsubscribe: true });

  it("'Temos uma informação importante sobre o seu voo' é mudança", () => {
    const assunto = "Temos uma informação importante sobre o seu voo para Congonhas";
    expect(passa(assunto)).toBe("candidate");
    expect(classify(assunto, "")).toBe("change");
  });

  it("'Seu voucher chegou!' passa; 'ainda dá tempo de deixar o voo do seu jeito', não", () => {
    expect(passa("Seu voucher chegou!")).toBe("candidate");
    expect(passa("Ana, ainda dá tempo de deixar o voo do seu jeito")).toBe("skip");
  });
});
