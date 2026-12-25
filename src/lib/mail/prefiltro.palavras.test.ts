// Issue 127: palavras do pré-filtro que nenhum teste conferia, achadas pela mutação
// (docs/piloto-mutacao.md). Um acento ou um plural perdido aqui faz o app deixar de ler o
// e-mail de uma passagem, em silêncio. O comportamento conferido é o do app de hoje.
import { describe, expect, it } from "vitest";
import {
  bodyDecision,
  bodySignals,
  classify,
  headerDecision,
  isTravelSender,
  senderDomain,
} from "./prefilter";

const DE_FORA = "Agência Fictícia <contato@example.com>";
const DA_COMPANHIA = "Azul <noreply@voeazul.com.br>";
const decidir = (from: string, subject: string, listUnsubscribe = false) =>
  headerDecision({ from, subject, listUnsubscribe });

describe("quem mandou", () => {
  it("só o domínio, em minúsculas; sem endereço, vazio", () => {
    expect(senderDomain("Fulana <Fulana@Mail.Example.COM>")).toBe("mail.example.com");
    expect(senderDomain("sem endereço")).toBe("");
  });

  it("vale o domínio da companhia e o que vem antes dele, não um parecido", () => {
    expect(isTravelSender("voeazul.com.br")).toBe(true);
    expect(isTravelSender("e.voeazul.com.br")).toBe(true);
    expect(isTravelSender("naovoeazul.com.br")).toBe(false);
    expect(isTravelSender("voeazul.com.br.example.com")).toBe(false);
  });
});

describe("assunto de compra passa, mesmo de remetente desconhecido e com cabeçalho de lista", () => {
  it.each([
    "Localizador da sua viagem",
    "Código da reserva",
    "Codigo de reserva",
    "Confirmação",
    "Confirmacao",
    "Sua compra",
    "Bilhete eletrônico",
    "E-ticket",
    "Eticket",
    "Itinerário",
    "Itinerario",
    "Check-in",
    "Checkin",
    "Cartão de embarque",
    "Cartao de embarque",
    "Remarcação",
    "Remarcacao",
    "Alteração",
    "Alteracao",
    "Reembolso",
    "Crédito",
    "Credito",
    "Voucher",
    "Emissão",
    "Emissao",
    "Pedido 123",
    "Pedido cancelado",
    "Compra cancelada",
    "Cancelamento",
  ])("%s", (assunto) => {
    expect(decidir(DE_FORA, assunto, true)).toBe("candidate");
  });
});

describe("propaganda é descartada, mesmo da companhia", () => {
  it.each([
    "Oferta para você",
    "Ofertas da semana",
    "Promoção de verão",
    "Promocao de verao",
    "Promoções de verão",
    "Promocoes de verao",
    "Promo relâmpago",
    "Desconto para você",
    "Descontos de até metade",
    "Imperdível",
    "Imperdivel",
    "Black Friday",
    "BlackFriday",
    "Seu cupom chegou",
    "Aproveite",
    "Só hoje",
    "So hoje",
    "Newsletter",
    "Trechos a partir de R$ 99",
  ])("%s", (assunto) => {
    expect(decidir(DA_COMPANHIA, assunto)).toBe("skip");
  });

  it("com palavra de compra e de propaganda, decide quem mandou", () => {
    const assunto = "Sua reserva com desconto";
    expect(decidir(DA_COMPANHIA, assunto, true)).toBe("candidate");
    expect(decidir(DE_FORA, assunto)).toBe("candidate");
  });

  it("sem nenhuma das duas: a companhia passa se não for lista; o resto não", () => {
    expect(decidir(DA_COMPANHIA, "Informações para você")).toBe("candidate");
    expect(decidir(DA_COMPANHIA, "Informações para você", true)).toBe("skip");
    expect(decidir(DE_FORA, "Informações para você")).toBe("skip");
  });
});

describe("mudança de voo, com e sem acento, no singular e no plural", () => {
  it.each([
    "Voo alterado",
    "Voos alterados",
    "Viagem alterada",
    "Alteração de voo",
    "Alteracao de voo",
    "Alterações no voo",
    "Alteracoes no voo",
    "Mudança no voo",
    "Mudancas no voo",
    "Reprogramação do voo",
    "Reprogramacao do voo",
    "Viagens reprogramadas",
    "Voo reacomodado",
    "Reacomodação do voo",
    "Reacomodacao do voo",
    "Passagem remarcada",
    "Passagens remarcadas",
    "Remarcação da passagem",
    "Remarcacao da passagem",
    "Voo antecipado",
    "Viagens antecipadas",
    "Voo adiado",
    "Voos adiados",
    "Voo atrasado",
    "Voos atrasados",
    "Atraso no voo",
    "Atrasos nos voos",
    "Novo horário do voo",
    "Novo horario do voo",
    "Informação importante sobre o seu voo",
    "Informacao importante sobre seu voo",
    "Flight change",
    "Flights changed",
    "Flight rescheduled",
    "Flight delayed",
    "Vôo alterado",
    "Vôos alterados",
  ])("%s", (assunto) => {
    expect(classify(assunto, "")).toBe("change");
    expect(decidir(DE_FORA, assunto, true)).toBe("candidate");
  });

  it("palavra parecida não conta", () => {
    expect(classify("Changing rooms", "")).toBe("other");
    expect(classify("Atrasadíssimo", "")).toBe("other");
  });

  it.each([
    "Seu voo foi alterado: aproveite",
    "Seus voos foram alterados: aproveite",
    "Sua viagem foi alterada: aproveite",
    "Suas  viagens foram alteradas: aproveite",
    "Seu vôo foi alterado: aproveite",
    "Seus vôos foram alterados: aproveite",
    "Your flight has changed: aproveite",
    "Your flights have changed: aproveite",
  ])("fala da viagem da pessoa, não é propaganda: %s", (assunto) => {
    expect(decidir(DE_FORA, assunto, true)).toBe("candidate");
  });
});

describe("tipo do e-mail pelo assunto e pelo corpo", () => {
  it.each([
    ["Reembolso aprovado", "credit"],
    ["Seu crédito está disponível", "credit"],
    ["Seu credito está disponível", "credit"],
    ["Seu voucher", "credit"],
    ["Faça seu check-in", "checkin"],
    ["Faça seu checkin", "checkin"],
    ["Seu cartão de embarque", "checkin"],
    ["Seu cartao de embarque", "checkin"],
    ["Flight canceled", "cancellation"],
    ["Flight cancelled", "cancellation"],
    ["Olá", "other"],
  ])("%s → %s", (assunto, tipo) => {
    expect(classify(assunto, "")).toBe(tipo);
  });

  it.each([
    "Alteração de voo",
    "Alteracao do horario",
    "Alteração no horário",
    "Mudança de horário",
    "Mudanca de horario",
    "Houve uma alteração no itinerário",
    "Houve alteracao do itinerario",
    "Houve mudanca no vôo",
  ])("corpo que fala da mudança: %s", (corpo) => {
    expect(classify("Aviso", corpo)).toBe("change");
  });

  it("e-ticket novo ou atualizado não é tratado como a primeira compra", () => {
    const corpo = "Mudança de horário";
    expect(classify("Seu e-ticket", corpo)).toBe("confirmation");
    expect(classify("Seu eticket", corpo)).toBe("confirmation");
    expect(classify("Seu e-ticket atualizado", corpo)).toBe("change");
    expect(classify("Sua reserva atualizada", corpo)).toBe("change");
    expect(classify("Confirmação do novo voo", corpo)).toBe("change");
  });

  it("só o começo do corpo conta: o rodapé longo não decide", () => {
    expect(classify("Olá", `${"a ".repeat(1500)}Voo alterado, compra`)).toBe("other");
  });
});

describe("sinais no corpo", () => {
  it.each([
    "Localizador ABC123",
    "Código da reserva: ABC123",
    "Codigo de reserva - ABC123",
    "Reserva nº ABC123",
    "PNR: abc123",
    "Record locator #ABC123",
  ])("acha o localizador em '%s'", (texto) => {
    expect(bodySignals(texto).locator).toBe("ABC123");
  });

  it("sem localizador, aeroporto, voo ou valor: nenhum sinal", () => {
    expect(bodySignals("Texto com QQQ e nada mais")).toEqual({
      locator: null,
      airports: [],
      flightNumber: false,
      money: false,
    });
    expect(bodySignals("tudo em minúsculas").airports).toEqual([]);
  });

  it("número de voo e valor, com e sem espaço", () => {
    for (const t of ["Voo G31234", "Voo G3 1234", "Voo G3-1234"])
      expect(bodySignals(t).flightNumber, t).toBe(true);
    for (const t of ["R$ 100", "R$100"]) expect(bodySignals(t).money, t).toBe(true);
    expect(bodySignals("R$ a combinar").money).toBe(false);
  });

  it("mudança e cancelamento passam com um sinal; os outros precisam de dois", () => {
    const corpo = "Localizador ABC123";
    expect(bodyDecision(corpo, "change")).toBe("candidate");
    expect(bodyDecision(corpo, "cancellation")).toBe("candidate");
    expect(bodyDecision(corpo, "confirmation")).toBe("skip");
  });
});
