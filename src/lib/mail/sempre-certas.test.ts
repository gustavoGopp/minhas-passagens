// Quinta entrega, "passagens sempre certas": as 4 regras aprovadas pelo dono em
// 24/12/2026. Os casos de dúvida vieram das auditorias do mesmo dia.
//   1. A companhia muda um voo que está sem código no app → "Seu voo mudou?", com antes e depois.
//   2. Dois bilhetes pagos para o mesmo voo → aviso para cancelar um.
//   3. E-mail de viagem que já passou → "Já passaram", desmarcada.
//   4. Voucher da companhia → aparece em Créditos, para confirmar (voucher.test.ts).
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { AVISO_MUDANCA_DE_QUAL, decideCandidates, type Candidate } from "./dedupe";
import { doisBilhetes } from "./dois-bilhetes";
import { AVISO_CANCELA_PARTE } from "./juntar";
import { eventoDaMudanca, mudancasDeVoo } from "./mudancas";
import { idsQueJaPassaram } from "./passadas";
import { classify, corpoFalaDoVoo } from "./prefilter";

const AGORA = "2027-01-10T15:00:00Z";
type Trecho = [origem: string, destino: string, partida: string, passageiro?: string];
const CEDO: Trecho = ["SDU", "CGH", "2027-01-18T06:35"];
const TARDE: Trecho = ["SDU", "CGH", "2027-01-18T12:55"];
const VOLTA: Trecho = ["CGH", "SDU", "2027-01-21T20:10"];

const passagem = (campos: Partial<BookingRow> = {}): BookingRow => ({
  id: "b1",
  locator: null,
  airline: "AD",
  seller: "Decolar",
  channel: "agency",
  amount_cents: 17583,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-29",
  tag: "personal",
  status: "active",
  source: "email",
  notes: null,
  ...campos,
});
const voo = (id: string, [origin, destination, local, passenger]: Trecho, booking = "b1") =>
  ({
    id,
    booking_id: booking,
    airline: "AD",
    flight_number: null,
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: passenger ?? null,
    checkin_done: false,
  }) satisfies FlightRow;

function email(
  campos: Partial<BookingDraft>,
  trechos: Trecho[],
  { id = "e1", classe = "confirmation", em = "2027-01-10T11:00:00Z" } = {},
): Candidate & { classe: string } {
  return {
    id,
    classe,
    receivedAt: em,
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "AD",
      purchased_on: em.slice(0, 10),
      ...campos,
      legs: trechos.map(([origin, destination, departure_local, passenger]) => ({
        airline: "AD",
        flight_number: "",
        origin,
        destination,
        departure_local,
        arrival_local: "",
        passenger: passenger ?? "",
      })),
    },
  };
}
const mudou = (trechos: Trecho[], campos: Partial<BookingDraft> = {}, opcoes = {}) =>
  email({ locator: "TESTE1", ...campos }, trechos, { classe: "change", ...opcoes });

function ler(
  candidates: (Candidate & { classe: string })[],
  bookings = [passagem()],
  flights: FlightRow[] = [voo("f1", CEDO)],
) {
  const decisions = decideCandidates({ candidates, bookings, flights });
  const base = { decisions, bookings, flights, now: AGORA };
  return {
    decisions,
    mudancas: mudancasDeVoo({ ...base, candidates, alteradaEm: new Map(), importados: [] }),
    // O valor em reais vem com espaço fixo depois de "R$".
    dois: doisBilhetes({ ...base, candidates }).map((d) => ({
      ...d,
      texto: d.texto.replace(/\u00a0/g, " "),
    })),
  };
}

describe("regra 1: a companhia muda um voo que está sem código no app", () => {
  it("6h35 para 12h55 no mesmo dia → pergunta 'Seu voo mudou?', com antes e depois", () => {
    const { decisions, mudancas } = ler([mudou([TARDE])]);
    expect(mudancas).toEqual([
      {
        key: "voo-mudou:f1:2027-01-18T12:55",
        // Linha 15 da tabela "Compra protegida" (24/12/2026).
        direito:
          "Mudou mais de 30 minutos. Se foi a companhia e não servir, você pode pedir outro voo ou todo o dinheiro de volta.",
        ajuda: "/app/passagens/b1?ajuda=1&voo=f1&caso=mudou&para=2027-01-18T15%3A55%3A00.000Z",
        titulo: "Seu voo mudou? SDU → CGH",
        texto: "Antes: seg 18/01 às 06:35. Depois: seg 18/01 às 12:55.",
        urgente: false,
        emails: ["e1"],
      },
    ]);
    // Na tela: desmarcada, mexe na cadastrada e guarda o código e o valor pago.
    expect(decisions[0]).toMatchObject({ kind: "update", bookingId: "b1", desmarcada: true });
    expect(decisions[0].junta?.draft).toMatchObject({ locator: "TESTE1", amount: "175,83" });
    expect(decisions[0].junta?.draft.legs).toHaveLength(1);
  });

  it("e-mail que lista o voo original e o novo → vale o novo", () => {
    expect(ler([mudou([CEDO, TARDE])]).mudancas).toHaveLength(1);
  });

  it("o valor do voucher lido como valor da passagem não atrapalha nem troca o valor pago", () => {
    const { decisions, mudancas } = ler([mudou([TARDE], { amount: "200,00" })]);
    expect(mudancas).toHaveLength(1);
    expect(decisions[0].junta?.draft.amount).toBe("175,83");
  });

  it("dois e-mails da mesma mudança → um aviso só, com o horário do mais novo", () => {
    const { mudancas } = ler([
      mudou([["SDU", "CGH", "2027-01-18T10:00"]], {}, { id: "e1", em: "2027-01-10T10:00:00Z" }),
      mudou([TARDE], {}, { id: "e2" }),
    ]);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].texto).toContain("Depois: seg 18/01 às 12:55");
  });

  it("muda só a volta de uma ida e volta → a ida fica como está", () => {
    const { decisions, mudancas } = ler(
      [mudou([["CGH", "SDU", "2027-01-21T21:30"]])],
      [passagem()],
      [voo("f1", CEDO), voo("f2", VOLTA)],
    );
    expect(mudancas.map((m) => m.titulo)).toEqual(["Seu voo mudou? CGH → SDU"]);
    expect(decisions[0].junta?.draft.legs.map((l) => l.departure_local.slice(0, 16))).toEqual([
      CEDO[2],
      "2027-01-21T21:30",
    ]);
  });

  it.each([
    ["confirmação de outra compra, não de mudança", [email({ locator: "TESTE1" }, [TARDE])]],
    ["outra companhia", [mudou([TARDE], { airline: "G3" })]],
    ["outro dia", [mudou([["SDU", "CGH", "2027-01-19T12:55"]])]],
    ["outra rota", [mudou([["SDU", "GRU", "2027-01-18T12:55"]])]],
    ["e-mail de antes da compra", [mudou([TARDE], {}, { em: "2026-11-20T10:00:00Z" })]],
    ["cancelamento", [mudou([TARDE], { status: "cancelled" as const })]],
  ])("%s → não diz que o voo mudou", (_, emails) => {
    const { decisions, mudancas } = ler(emails);
    expect(mudancas).toEqual([]);
    expect(decisions[0].kind).toBe("new");
  });

  it("passagem de outra pessoa → não; o mesmo nome escrito de outro jeito → sim", () => {
    const de = (nome: string) => [voo("f1", ["SDU", "CGH", "2027-01-18T06:35", nome])];
    const trecho: Trecho = ["SDU", "CGH", "2027-01-18T12:55", "Ana Souza"];
    expect(ler([mudou([trecho])], undefined, de("Bruno Souza")).mudancas).toEqual([]);
    expect(ler([mudou([trecho])], undefined, de("ANA LIMA SOUZA")).mudancas).toHaveLength(1);
    expect(ler([mudou([trecho])], undefined, de("SOUZA/ANA MRS")).mudancas).toHaveLength(1);
  });

  it("duas passagens sem código nesse dia e rota → o app não escolhe: desmarcada, com aviso", () => {
    const { decisions, mudancas } = ler(
      [mudou([TARDE])],
      [passagem(), passagem({ id: "b2" })],
      [voo("f1", CEDO), voo("f2", ["SDU", "CGH", "2027-01-18T07:10"], "b2")],
    );
    expect(mudancas).toEqual([]);
    expect(decisions[0]).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: AVISO_MUDANCA_DE_QUAL,
    });
  });

  it("dois códigos mudaram e só uma passagem está no app → um aviso; a outra linha pede conferência", () => {
    const { decisions, mudancas } = ler([
      mudou([TARDE], { locator: "TESTE1" }, { id: "e1", em: "2027-01-10T10:00:00Z" }),
      mudou([TARDE], { locator: "TESTE2" }, { id: "e2" }),
    ]);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].emails).toEqual(["e2"]);
    expect(decisions[0]).toMatchObject({ desmarcada: true, aviso: AVISO_MUDANCA_DE_QUAL });
  });

  it("a passagem já está com o horário novo → nada mudou", () => {
    expect(ler([mudou([TARDE])], undefined, [voo("f1", TARDE)]).mudancas).toEqual([]);
  });

  it("passagem cancelada ou com outro código no app → não mexe", () => {
    expect(ler([mudou([TARDE])], [passagem({ status: "cancelled" })]).mudancas).toEqual([]);
    expect(ler([mudou([TARDE])], [passagem({ locator: "OUTRO1" })]).mudancas).toEqual([]);
  });
});

// Casos que a auditoria de 24/12 achou.
describe("regra 1: a mudança é de outra compra", () => {
  it("compra direta na companhia, com valor ou outro horário, e depois a mudança dela → não liga", () => {
    const compra = (campos: Partial<BookingDraft>) =>
      email({ locator: "TESTE1", ...campos }, [["SDU", "CGH", "2027-01-18T08:00"]], {
        id: "e0",
        em: "2027-01-09T10:00:00Z",
      });
    expect(ler([compra({ amount: "300,00" }), mudou([TARDE])]).mudancas).toEqual([]);
    expect(ler([compra({}), mudou([TARDE])]).mudancas).toEqual([]);
  });

  it("e-mail que cita um horário original diferente do que está no app → não liga", () => {
    expect(ler([mudou([["SDU", "CGH", "2027-01-18T08:00"], TARDE])]).mudancas).toEqual([]);
  });

  it("confirmação que cita a taxa de remarcação no corpo é compra; o assunto de mudança vale", () => {
    const corpo = "Localizador TESTE1. Remarcação: taxa de R$ 450,00.";
    expect(classify("Confirmação da sua compra", corpo)).toBe("confirmation");
    expect(classify("Sua reserva está confirmada", corpo)).toBe("confirmation");
    expect(classify("Confirmação da alteração do seu voo", corpo)).toBe("change");
    expect(classify("Reserva TESTE1", corpo)).toBe("change");
  });

  it("na dúvida, a linha não entra marcada como passagem nova", () => {
    const { decisions } = ler([mudou([["SDU", "CGH", "2027-01-18T08:00"], TARDE])]);
    expect(decisions[0]).toMatchObject({ desmarcada: true, aviso: AVISO_MUDANCA_DE_QUAL });
  });

  it("confirmação de mudança no corpo continua mudança, mesmo com assunto de compra", () => {
    expect(classify("Seu e-ticket foi atualizado", "Seu voo foi alterado.")).toBe("change");
    expect(classify("Confirmação do seu novo itinerário", "Mudança de horário")).toBe("change");
  });
});

describe("regra 1: a mudança é da passagem do app", () => {
  const DEZ: Trecho = ["SDU", "CGH", "2027-01-18T10:00"];
  const antes = { id: "e0", em: "2027-01-08T10:00:00Z" };

  it.each([
    [
      "duas mudanças seguidas, a 2ª de 10:00 para 12:55",
      [mudou([DEZ], {}, antes), mudou([DEZ, TARDE])],
    ],
    [
      "a confirmação da companhia, com o mesmo voo e o mesmo valor",
      [email({ locator: "TESTE1", amount: "175,83" }, [CEDO], antes), mudou([TARDE])],
    ],
    [
      "um recibo com o mesmo valor depois da mudança",
      [mudou([TARDE], {}, antes), email({ locator: "TESTE1", amount: "175,83" }, [TARDE])],
    ],
    ["uma mudança mais velha, sem código", [mudou([DEZ], { locator: "" }, antes), mudou([TARDE])]],
  ])("%s → avisa, com o horário mais novo", (_, emails) => {
    const { mudancas } = ler(emails);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].texto).toContain("Antes: seg 18/01 às 06:35. Depois: seg 18/01 às 12:55");
  });

  it("uma mudança na volta, sem código, e outra na ida → uma linha só, com as duas", () => {
    const naVolta = mudou([CEDO, ["CGH", "SDU", "2027-01-21T21:30"]], { locator: "" }, antes);
    const { decisions, mudancas } = ler([naVolta, mudou([TARDE])], undefined, [
      voo("f1", CEDO),
      voo("f2", VOLTA),
    ]);
    expect(decisions.map((d) => d.kind)).toEqual(["duplicate", "update"]);
    expect(decisions[1].junta?.draft.legs.map((l) => l.departure_local.slice(0, 16))).toEqual([
      TARDE[2],
      "2027-01-21T21:30",
    ]);
    expect(mudancas).toHaveLength(2);
  });

  it("confirmação velha, de antes de a pessoa corrigir o horário → não segura a mudança", () => {
    const velha = email({}, [DEZ], { id: "e0", em: "2026-11-30T10:00:00Z" });
    const candidates = [velha, mudou([TARDE])];
    const alteradaEm = new Map([["b1", "2027-01-05T10:00:00Z"]]);
    const base = { bookings: [passagem()], flights: [voo("f1", CEDO)], alteradaEm };
    const decisions = decideCandidates({ candidates, ...base });
    const avisos = mudancasDeVoo({ decisions, candidates, ...base, importados: [], now: AGORA });
    expect(avisos.map((m) => m.key)).toEqual(["voo-mudou:f1:2027-01-18T12:55"]);
  });
});

describe("regra 1: nada some por causa da mudança", () => {
  const antigo = { id: "e0", em: "2027-01-02T10:00:00Z" };
  const comEdicao = (velho: ReturnType<typeof email>, flights: FlightRow[]) =>
    decideCandidates({
      candidates: [velho, mudou([TARDE])],
      bookings: [passagem()],
      flights,
      alteradaEm: new Map([["b1", "2027-01-05T10:00:00Z"]]),
    });
  const idaEVolta = [voo("f1", CEDO), voo("f2", VOLTA)];

  it.each([
    ["da volta", [VOLTA], "update"],
    ["de tudo", [CEDO, VOLTA], "cancel"],
  ])(
    "cancelamento %s, de antes de a pessoa mexer na passagem → continua na lista",
    (_, t, kind) => {
      const cancela = email({ status: "cancelled" }, t as Trecho[], {
        ...antigo,
        classe: "cancellation",
      });
      const [velho, novo] = comEdicao(cancela, idaEVolta);
      expect(velho).toMatchObject({ kind, desmarcada: true });
      expect(novo).toMatchObject({ kind: "new", desmarcada: true, aviso: AVISO_MUDANCA_DE_QUAL });
    },
  );

  it("confirmação velha com um trecho a mais → o trecho continua na lista", () => {
    const [velho] = comEdicao(email({}, [CEDO, VOLTA], antigo), [voo("f1", CEDO)]);
    expect(velho).toMatchObject({ kind: "update" });
    expect(velho.mudanca?.entra).toHaveLength(1);
  });

  it.each([
    ["para o dia seguinte", [["SDU", "CGH", "2027-01-19T06:35"]]],
    ["com um trecho que o app não tem", [TARDE, VOLTA]],
  ])("mudança %s → desmarcada, com aviso", (_, trechos) => {
    const { decisions } = ler([mudou(trechos as Trecho[])]);
    expect(decisions[0]).toMatchObject({ desmarcada: true, aviso: AVISO_MUDANCA_DE_QUAL });
  });

  it("cancelamento da volta e mudança da ida para outro dia → a linha fala dos dois", () => {
    const { decisions } = ler(
      [
        email({ locator: "TESTE1", amount: "200,00" }, [CEDO, VOLTA], antigo),
        mudou([VOLTA], { status: "cancelled" }, { id: "e2", em: "2027-01-05T10:00:00Z" }),
        mudou([["SDU", "CGH", "2027-01-19T06:35"]], {}, { id: "e3" }),
      ],
      undefined,
      idaEVolta,
    );
    const linha = decisions.find((d) => d.kind === "new");
    expect(linha?.aviso).toContain(AVISO_CANCELA_PARTE);
    expect(linha?.aviso).toContain(AVISO_MUDANCA_DE_QUAL);
  });

  it("regra de tarifa na confirmação não é mudança; o aviso de fato é", () => {
    const assunto = "Confirmação da sua compra";
    expect(classify(assunto, "Alteração de voo: taxa de R$ 450,00")).toBe("confirmation");
    expect(classify(assunto, "Houve mudança em nossa política de bagagem")).toBe("confirmation");
    expect(classify(assunto, "Houve mudança de horário do seu voo.")).toBe("change");
    expect(classify(assunto, "Seu voo AD4040 foi alterado.")).toBe("change");
  });

  it.each([
    "Seu voo foi cancelado.",
    "Seu voo AD4040 foi alterado.",
    "O horário do seu voo mudou.",
    "Mudança de horário",
    "Informamos a alteração de horário da sua reserva.",
    "A sua viagem SDU - CGH de 18/01/2027 foi cancelada.",
    "Devido ao cancelamento do seu voo AD4040, você recebeu um voucher.",
    "Seu voo AD4040 de Rio de Janeiro (SDU) para São Paulo (CGH) do dia 18/01 foi cancelado.",
    "Voo cancelado: AD4040",
    "Cancelamos o seu voo",
    "Seu voo\nsofreu uma alteração",
  ])("'%s' no corpo fala do voo", (corpo) => expect(corpoFalaDoVoo(corpo)).toBe(true));
});

describe("regra 2: dois bilhetes pagos para o mesmo voo", () => {
  const trip = (campos: Partial<BookingDraft> = {}, trecho = VOLTA, opcoes = {}) =>
    email(
      { seller: "Trip.com", channel: "agency", amount: "256,17", locator: "TESTE1", ...campos },
      [trecho],
      opcoes,
    );
  const noApp = [voo("f1", VOLTA)];

  it("um no app (Decolar) e outro só no Gmail (Trip.com) → avisa, com os dois valores", () => {
    const { dois } = ler([trip()], undefined, noApp);
    expect(dois).toEqual([
      {
        key: "dois-bilhetes:CGH-SDU:2027-01-21T20:10",
        titulo: "Dois bilhetes pagos para o mesmo voo? CGH → SDU",
        texto:
          "Voo de qui 21/01 às 20:10: Decolar (R$ 175,83) e Trip.com (R$ 256,17). Se comprou duas vezes, veja a multa de cada um e cancele um.",
        urgente: false,
        emails: ["e1"],
        fecho: "Confira os e-mails no app.",
      },
    ]);
    const evento = eventoDaMudanca(dois[0]);
    expect(evento.body).toContain("cancele um");
    expect(evento.body).not.toContain("horário antigo");
  });

  it("os dois só no Gmail → também avisa, uma vez", () => {
    const decolar = email({ seller: "Decolar", channel: "agency", amount: "175,83" }, [VOLTA], {
      id: "e2",
    });
    expect(ler([trip(), decolar], [], []).dois).toHaveLength(1);
  });

  it("dois códigos de companhia diferentes, comprados no site dela → avisa", () => {
    const { dois } = ler(
      [trip({ seller: "Azul", channel: "airline" })],
      [passagem({ seller: "Azul", channel: "airline", locator: "TESTE9" })],
      noApp,
    );
    expect(dois).toHaveLength(1);
  });

  it.each([
    ["a mesma agência, com o nome escrito de outro jeito", { seller: "Decolar.com", locator: "" }],
    [
      "a agência e a companhia: pode ser a mesma compra",
      { seller: "Azul", channel: "airline" as const },
    ],
    ["e-mail sem valor (lembrete)", { amount: "" }],
    ["bilhete cancelado", { status: "cancelled" as const }],
    ["outra companhia", { airline: "G3" }],
  ])("%s → não avisa", (_, campos) => {
    expect(ler([trip(campos)], undefined, noApp).dois).toEqual([]);
  });

  it("outro horário, voo que já saiu, passagem do app cancelada ou outra pessoa → não avisa", () => {
    expect(ler([trip({}, ["CGH", "SDU", "2027-01-21T18:00"])], undefined, noApp).dois).toEqual([]);
    const passado: Trecho = ["CGH", "SDU", "2027-01-07T20:10"];
    expect(ler([trip({}, passado)], undefined, [voo("f1", passado)]).dois).toEqual([]);
    expect(ler([trip()], [passagem({ status: "cancelled" })], noApp).dois).toEqual([]);
    const da = (nome: string): Trecho => ["CGH", "SDU", "2027-01-21T20:10", nome];
    expect(
      ler([trip({}, da("Ana Souza"))], undefined, [voo("f1", da("Bruno Souza"))]).dois,
    ).toEqual([]);
  });

  it("há um cancelamento por conferir da passagem do app → não avisa", () => {
    const cancela = email({ status: "cancelled", seller: "Decolar", channel: "agency" }, [VOLTA], {
      id: "e2",
      classe: "cancellation",
      em: "2027-01-10T12:00:00Z",
    });
    expect(ler([trip(), cancela], undefined, noApp).dois).toEqual([]);
  });
});

describe("regra 2: nunca manda cancelar o único bilhete bom", () => {
  const nova = (hora = "20:10") =>
    email(
      { seller: "Trip.com", channel: "agency", amount: "256,17", locator: "PEDIDO12345" },
      [["CGH", "SDU", `2027-01-21T${hora}`]],
      { id: "nova" },
    );
  const app = (campos: Partial<BookingRow> = {}) => [
    passagem({ seller: "Decolar", locator: "TESTE1", ...campos }),
  ];
  const idaEVolta = [voo("f1", CEDO), voo("f2", VOLTA)];

  it("sem mudança pendente, avisa", () => {
    expect(ler([nova()], app(), idaEVolta).dois).toHaveLength(1);
  });

  it.each([
    ["a companhia cancelou só a volta", app(), mudou([VOLTA], { status: "cancelled" })],
    ["a companhia mudou o horário", app(), mudou([["CGH", "SDU", "2027-01-21T22:10"]])],
    [
      "cancelamento com código, passagem sem código no app",
      app({ locator: null }),
      mudou([VOLTA], { status: "cancelled" }, { classe: "cancellation" }),
    ],
    [
      "a companhia mudou, e o app tem o pedido da agência",
      app({ locator: "DEC998877" }),
      mudou([["CGH", "SDU", "2027-01-21T22:10"]]),
    ],
    [
      "a companhia mudou para outro dia, e o app está sem código",
      app({ locator: null }),
      mudou([["CGH", "SDU", "2027-01-22T20:10"]]),
    ],
  ])("%s e a pessoa comprou outro → não avisa", (_, bookings, pendente) => {
    expect(ler([pendente, nova()], bookings, idaEVolta).dois).toEqual([]);
  });

  it("cancelamento de outra pessoa no mesmo dia → o aviso continua", () => {
    const de = (nome: string, h = "20:10"): Trecho => ["CGH", "SDU", `2027-01-21T${h}`, nome];
    const cancela = mudou([de("Bruno Souza", "08:00")], { status: "cancelled", locator: "TESTE7" });
    const minha = email(
      { seller: "Trip.com", channel: "agency", amount: "256,17" },
      [de("Ana Lima")],
      {
        id: "nova",
      },
    );
    expect(ler([cancela, minha], app(), [voo("f2", de("Ana Lima"))]).dois).toHaveLength(1);
  });

  it.each(["corporate", "miles"] as const)(
    "pedido de 6 números no canal %s e o código da companhia → pode ser a mesma compra",
    (channel) => {
      const pedido = email({ seller: "Onfly", channel, amount: "175,83", locator: "482913" }, [
        VOLTA,
      ]);
      const daAzul = email(
        { seller: "Azul", channel: "airline", amount: "175,83", locator: "TESTE1" },
        [VOLTA],
        { id: "e2" },
      );
      expect(ler([pedido, daAzul], [], []).dois).toEqual([]);
    },
  );

  it("duas pessoas com título antes do nome → não avisa", () => {
    const da = (nome: string): Trecho => ["CGH", "SDU", "2027-01-21T20:10", nome];
    const dela = email({ seller: "Trip.com", channel: "agency", amount: "256,17" }, [
      da("MR JOAO LIMA"),
    ]);
    expect(ler([dela], undefined, [voo("f1", da("MR PEDRO SOUZA"))]).dois).toEqual([]);
    expect(ler([dela], undefined, [voo("f1", da("Sr. João Lima"))]).dois).toHaveLength(1);
  });
});

describe("regra 3: e-mail de viagem que já passou", () => {
  const passados = (candidates: (Candidate & { classe: string })[], flights: FlightRow[] = []) => {
    const bookings = flights.length ? [passagem({ locator: "TESTE1" })] : [];
    const decisions = decideCandidates({ candidates, bookings, flights });
    return [...idsQueJaPassaram(decisions, candidates, AGORA)];
  };
  const EM_NOVEMBRO = { em: "2026-11-01T10:00:00Z" };

  it("todos os voos já saíram → 'Já passaram'; se falta um, não", () => {
    const ida: Trecho = ["SDU", "CGH", "2026-11-10T07:00"];
    expect(passados([email({}, [ida], EM_NOVEMBRO)])).toEqual(["e1"]);
    expect(passados([email({}, [ida, VOLTA], EM_NOVEMBRO)])).toEqual([]);
  });

  it("vale a hora do aeroporto: o voo de hoje que ainda não saiu fica na lista", () => {
    // AGORA é 12:00 em Brasília.
    expect(passados([email({}, [["SDU", "CGH", "2027-01-10T11:59"]])])).toEqual(["e1"]);
    expect(passados([email({}, [["SDU", "CGH", "2027-01-10T12:01"]])])).toEqual([]);
  });

  it("voo de antes do próprio e-mail: o ano pode estar errado, continua à vista", () => {
    expect(passados([email({}, [["SDU", "CGH", "2026-01-18T07:00"]])])).toEqual([]);
  });

  it("compra e e-mail de depois da viagem, do mesmo código → os dois já passaram", () => {
    const ida: Trecho = ["SDU", "CGH", "2026-11-10T07:00"];
    const compra = email({ locator: "TESTE5" }, [ida], EM_NOVEMBRO);
    const nota = email({ locator: "TESTE5" }, [ida], { id: "e2", em: "2026-11-20T10:00:00Z" });
    expect(passados([compra, nota]).sort()).toEqual(["e1", "e2"]);
  });

  it("lembrete da ida que já foi, juntado a uma passagem com a volta pela frente → fica", () => {
    const ida: Trecho = ["SDU", "CGH", "2027-01-08T07:00"];
    const opcoes = { em: "2027-01-07T10:00:00Z" };
    const mudada = mudou([["SDU", "CGH", "2027-01-08T08:00"]], {}, opcoes);
    expect(passados([mudada], [voo("f1", ida), voo("f2", VOLTA)])).toEqual([]);
  });

  it("cancelamento da volta que ainda vem, com a ida já feita → fica, no app ou só no Gmail", () => {
    const ida: Trecho = ["SDU", "CGH", "2027-01-08T07:00"];
    const cancela = mudou([VOLTA], { status: "cancelled" }, { em: "2027-01-07T10:00:00Z" });
    expect(passados([cancela], [voo("f1", ida), voo("f2", VOLTA)])).toEqual([]);
    const compra = email({ locator: "TESTE1", amount: "300,00" }, [ida, VOLTA], {
      id: "e0",
      em: "2026-12-01T10:00:00Z",
    });
    expect(passados([compra, cancela])).toEqual([]);
  });

  it("e-mail com data ilegível ou sem trecho → fica à vista", () => {
    expect(passados([email({}, [["SDU", "CGH", ""]])])).toEqual([]);
    expect(passados([email({}, [])])).toEqual([]);
  });
});
