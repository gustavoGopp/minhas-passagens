// Tabela 115, aprovada pelo dono em 03/12 ("Aprovo as 7 tabelas e as decisões da
// importação") e lida com o plano B de 04/12: a passagem de exemplo JÁ está cadastrada e
// chega um e-mail. Uma linha da tabela = um teste com o número da linha. Mudar uma linha
// pede a aprovação do dono.
//
// Regra em uma frase: um e-mail só mexe nos trechos que cita; nunca apaga nem cancela
// trecho que não cita; toda mudança que remove ou cancela vem desmarcada, com "antes e
// depois". Exceção aprovada em 04/12: cancelamento com o MESMO código, citando todos os
// trechos, continua marcado.
//
// Passagem de exemplo (fictícia): ida SDU→CGH seg 14/12 07:00; volta CGH→SDU qui 17/12
// 19:00; R$ 800,00; comprada em 01/11; código ABC123.
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";

type Trecho = [origem: string, destino: string, partida: string];
const IDA: Trecho = ["SDU", "CGH", "2026-12-14T07:00"];
const VOLTA: Trecho = ["CGH", "SDU", "2026-12-17T19:00"];

const passagem = (campos: Partial<BookingRow> = {}): BookingRow => ({
  id: "b1",
  locator: "ABC123",
  airline: "G3",
  seller: null,
  channel: "airline",
  amount_cents: 80000,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on: "2026-11-01",
  tag: "personal",
  status: "active",
  source: "email",
  notes: null,
  ...campos,
});
const voo = (id: string, origin: string, destination: string, departs_at: string): FlightRow => ({
  id,
  booking_id: "b1",
  airline: "G3",
  flight_number: null,
  origin,
  destination,
  departs_at,
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
// 07:00 e 19:00 no horário de Brasília.
const VOOS = [
  voo("f-ida", "SDU", "CGH", "2026-12-14T10:00:00.000Z"),
  voo("f-volta", "CGH", "SDU", "2026-12-17T22:00:00.000Z"),
];

function email(campos: Partial<BookingDraft>, trechos: Trecho[], id = "email"): Candidate {
  return {
    id,
    receivedAt: "2026-12-10T08:00:00Z",
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "G3",
      purchased_on: "2026-12-10",
      ...campos,
      legs: trechos.map(([origin, destination, departure_local]) => ({
        airline: "G3",
        flight_number: "",
        origin,
        destination,
        departure_local,
        arrival_local: "",
        passenger: "",
      })),
    },
  };
}

const decidir = (candidates: Candidate[], bookings = [passagem()], flights = VOOS) =>
  decideCandidates({ candidates, bookings, flights });
const aUnica = (c: Candidate, bookings = [passagem()], flights = VOOS) =>
  decidir([c], bookings, flights)[0];

const JA_CADASTRADA = { id: "email", kind: "duplicate", bookingId: null, coveredBy: "b1" };
const trechosDe = (d: BookingDraft) =>
  d.legs.map((l) => `${l.id ?? "novo"} ${l.origin}-${l.destination} ${l.departure_local}`);

describe("tabela 115: chega um e-mail e a passagem já está cadastrada", () => {
  it("linha 1: lembrete de check-in da ida, mesmo código, mesmo horário → 'Já cadastrada', nada muda", () => {
    expect(aUnica(email({ locator: "ABC123" }, [IDA]))).toEqual(JA_CADASTRADA);
  });

  it("linha 2: e-mail com os dois trechos, mesmos horários → 'Já cadastrada'", () => {
    expect(aUnica(email({ locator: "ABC123" }, [IDA, VOLTA]))).toEqual(JA_CADASTRADA);
  });

  it("linha 3: remarcação que cita só a ida, 09:00 → só a ida muda; a volta continua; vem MARCADA", () => {
    const d = aUnica(email({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"]]));
    expect(d).toMatchObject({ kind: "update", bookingId: "b1" });
    expect(d.desmarcada).toBeUndefined();
    expect(d.mudanca).toEqual({
      muda: [
        { id: "f-ida", rota: "SDU → CGH", antes: "2026-12-14T07:00", depois: "2026-12-14T09:00" },
      ],
      entra: [],
      sai: [],
    });
    expect(trechosDe(d.junta!.draft)).toEqual([
      "f-ida SDU-CGH 2026-12-14T09:00",
      "f-volta CGH-SDU 2026-12-17T19:00",
    ]);
  });

  it("linha 4: remarcação que cita os dois trechos, volta 21:00 → volta 21:00, ida igual, valor mantido", () => {
    const d = aUnica(email({ locator: "ABC123" }, [IDA, ["CGH", "SDU", "2026-12-17T21:00"]]));
    expect(d).toMatchObject({ kind: "update", bookingId: "b1" });
    expect(d.desmarcada).toBeUndefined();
    expect(d.mudanca).toEqual({
      muda: [
        { id: "f-volta", rota: "CGH → SDU", antes: "2026-12-17T19:00", depois: "2026-12-17T21:00" },
      ],
      entra: [],
      sai: [],
    });
    expect(d.junta!.draft).toMatchObject({ amount: "800,00", purchased_on: "2026-11-01" });
  });

  it("linha 5: cancelamento com código que cita só a volta → NÃO cancela tudo; desmarcado; ao confirmar, o trecho sai com nota", () => {
    const d = aUnica(email({ locator: "ABC123", status: "cancelled" }, [VOLTA]));
    expect(d).toMatchObject({
      kind: "update",
      bookingId: "b1",
      desmarcada: true,
      aviso: "O e-mail mais novo cancela só um trecho: confira.",
    });
    expect(d.mudanca).toEqual({
      muda: [],
      entra: [],
      sai: [{ id: "f-volta", rota: "CGH → SDU", antes: "2026-12-17T19:00" }],
    });
    expect(d.junta!.draft.status).toBe("active");
    expect(trechosDe(d.junta!.draft)).toEqual(["f-ida SDU-CGH 2026-12-14T07:00"]);
    expect(d.junta!.draft.notes).toMatch(/CGH → SDU.*17\/12\/2026.*cancelado/);
  });

  it("linha 6: cancelamento SEM código que cita os dois trechos → propõe cancelar a passagem que tem esses trechos, DESMARCADO", () => {
    const d = aUnica(email({ status: "cancelled" }, [IDA, VOLTA]));
    expect(d).toMatchObject({ kind: "cancel", bookingId: "b1", desmarcada: true });
  });

  it("linha 7: lembrete de check-in da ida SEM código, mesmo horário → 'Já cadastrada'", () => {
    expect(aUnica(email({}, [IDA]))).toEqual(JA_CADASTRADA);
  });

  // Plano B de 04/12, que mudou esta parte da linha 7.
  it("linha 7 (plano B): lembrete com código DIFERENTE do cadastrado, mesmo horário → linha à parte, desmarcada, com aviso", () => {
    expect(aUnica(email({ locator: "XYZ789" }, [IDA]))).toEqual({
      id: "email",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: "Parece a mesma passagem do código ABC123: confira antes de importar.",
    });
  });

  it("linha 8: cancelamento sem código que cita só a volta → igual à linha 5", () => {
    const d = aUnica(email({ status: "cancelled" }, [VOLTA]));
    expect(d).toMatchObject({ kind: "update", bookingId: "b1", desmarcada: true });
    expect(d.mudanca!.sai).toEqual([
      { id: "f-volta", rota: "CGH → SDU", antes: "2026-12-17T19:00" },
    ]);
    expect(trechosDe(d.junta!.draft)).toEqual(["f-ida SDU-CGH 2026-12-14T07:00"]);
  });

  it("linha 9: remarcação sem código, ida passa para 15/12 07:00, volta igual → pergunta 'Isto substitui a passagem de 14/12?'; não cria repetida", () => {
    const d = aUnica(email({}, [["SDU", "CGH", "2026-12-15T07:00"], VOLTA]));
    expect(d).toMatchObject({
      kind: "update",
      bookingId: "b1",
      desmarcada: true,
      pergunta: "Isto substitui a passagem de 14/12/2026?",
    });
    expect(d.mudanca).toEqual({
      muda: [
        { id: "f-ida", rota: "SDU → CGH", antes: "2026-12-14T07:00", depois: "2026-12-15T07:00" },
      ],
      entra: [],
      sai: [],
    });
  });
});

// Decisão do dono de 04/12: exceção à frase "tudo que cancela vem desmarcado".
describe("cancelamento com o mesmo código, citando todos os trechos (decisão do dono de 04/12)", () => {
  it("continua vindo como 'Cancelamento', MARCADO, como antes", () => {
    const d = aUnica(email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA]));
    expect(d).toMatchObject({ kind: "cancel", bookingId: "b1" });
    expect(d.desmarcada).toBeUndefined();
  });

  it("passagem que já está cancelada + o mesmo cancelamento de novo → 'Já cadastrada'", () => {
    const d = aUnica(email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA]), [
      passagem({ status: "cancelled" }),
    ]);
    expect(d).toMatchObject({ kind: "duplicate", coveredBy: "b1" });
  });
});

// Linha nova aprovada pelo dono em 04/12 ("quero o aviso no PR seguinte").
describe("lembrete do MESMO código que chega depois de um cancelamento", () => {
  const AVISO = "Há um cancelamento anterior do código ABC123: confira antes de importar.";

  it("contra passagem cadastrada já cancelada: não a reativa sozinho; vem desmarcado, com aviso", () => {
    const d = aUnica(email({ locator: "ABC123" }, [IDA, VOLTA]), [
      passagem({ status: "cancelled" }),
    ]);
    expect(d).toMatchObject({ kind: "update", bookingId: "b1", desmarcada: true, aviso: AVISO });
  });

  it("no mesmo lote, nada cadastrado: compra + cancelamento + lembrete depois → uma linha desmarcada, com aviso", () => {
    const d = decidir(
      [
        {
          ...email({ locator: "ABC123", amount: "800,00" }, [IDA, VOLTA], "compra"),
          receivedAt: "2026-11-01T10:00:00Z",
        },
        {
          ...email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA], "cancelamento"),
          receivedAt: "2026-11-10T09:00:00Z",
        },
        email({ locator: "ABC123" }, [IDA, VOLTA], "lembrete"),
      ],
      [],
      [],
    );
    expect(d.find((x) => x.id === "lembrete")).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: AVISO,
    });
  });
});

describe("o que não pode acontecer com a passagem cadastrada", () => {
  it("e-mail de OUTRA viagem (outra rota), sem código, não mexe na passagem: é uma passagem nova", () => {
    expect(aUnica(email({}, [["SDU", "BSB", "2026-12-20T08:00"]]))).toEqual({
      id: "email",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
  });

  it("duas passagens cadastradas nunca são juntadas entre si por causa de um e-mail", () => {
    const outra = passagem({ id: "b2", locator: "PED998877", channel: "agency" });
    const d = decidir(
      [email({}, [IDA])],
      [passagem(), outra],
      [...VOOS, { ...VOOS[0], id: "g-ida", booking_id: "b2" }],
    );
    // Serve para as duas: empate. Fica à parte, desmarcado, com aviso; nada muda nelas.
    expect(d[0]).toMatchObject({ kind: "new", desmarcada: true });
  });

  // Achado pelo teste de propriedade: a passagem cadastrada está cancelada e chega um
  // e-mail que cita só a volta. A ida, que ninguém citou, não pode sair.
  it("passagem cadastrada cancelada + e-mail que cita só a volta → nenhum trecho sai; desmarcado, com aviso", () => {
    const d = aUnica(email({ locator: "ABC123" }, [VOLTA]), [passagem({ status: "cancelled" })]);
    expect(d).toMatchObject({
      kind: "update",
      bookingId: "b1",
      desmarcada: true,
      aviso: "Há um cancelamento anterior do código ABC123: confira antes de importar.",
      mudanca: { muda: [], entra: [], sai: [] },
    });
    expect(trechosDe(d.junta!.draft)).toEqual([
      "f-ida SDU-CGH 2026-12-14T07:00",
      "f-volta CGH-SDU 2026-12-17T19:00",
    ]);
  });

  it("e-mail com o mesmo código e um trecho a mais (a volta que faltava) → entra o trecho, marcado, sem tirar nada", () => {
    const d = aUnica(email({ locator: "ABC123" }, [IDA, VOLTA]), [passagem()], [VOOS[0]]);
    expect(d).toMatchObject({ kind: "update", bookingId: "b1" });
    expect(d.desmarcada).toBeUndefined();
    expect(d.mudanca).toEqual({
      muda: [],
      entra: [{ rota: "CGH → SDU", depois: "2026-12-17T19:00" }],
      sai: [],
    });
  });
});

// Achados da revisão em sessão limpa, rodada 1 (PR 153). Fora das linhas da tabela; a
// regra seguida é a do plano B: na dúvida, linha desmarcada, com aviso.
describe("revisão, rodada 1", () => {
  const PARECE = "Parece a passagem já cadastrada com o código ABC123: confira antes de importar.";
  const compra = (campos: Partial<BookingDraft>) =>
    aUnica(email({ amount: "800,00", ...campos }, [IDA, VOLTA]));

  it("G1: compra com valor e os mesmos voos, sem código ou com outro código → não entra marcada como nova", () => {
    expect(compra({})).toMatchObject({ kind: "new", desmarcada: true, aviso: PARECE });
    expect(compra({ locator: "XYZ789" })).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: PARECE,
    });
  });

  it("G1: passagem cadastrada à mão, SEM código + e-mail de compra com código e os mesmos voos → desmarcada, com aviso", () => {
    const d = aUnica(email({ locator: "ABC123", amount: "800,00" }, [IDA, VOLTA]), [
      passagem({ locator: null }),
    ]);
    expect(d).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: "Parece uma passagem já cadastrada sem código: confira antes de importar.",
    });
  });

  it("G1: compra com valor de OUTRA viagem (só a ida igual) continua nova e marcada", () => {
    const d = aUnica(
      email({ locator: "XYZ789", amount: "500,00" }, [IDA, ["CGH", "SDU", "2026-12-20T19:00"]]),
    );
    expect(d).toEqual({ id: "email", kind: "new", bookingId: null, coveredBy: null });
  });

  it("G2: cancelamento com o MESMO código cujos trechos não batem → nunca 'Já cadastrada': cancelamento desmarcado, com aviso", () => {
    const esperado = {
      kind: "cancel",
      bookingId: "b1",
      desmarcada: true,
      aviso:
        "O cancelamento tem o código desta passagem, mas cita outro trecho: confira antes de cancelar.",
    };
    const outro: Trecho = ["SDU", "GRU", "2026-12-14T07:00"];
    expect(aUnica(email({ locator: "ABC123", status: "cancelled" }, [outro]))).toMatchObject(
      esperado,
    );
    expect(
      aUnica(
        email({ locator: "ABC123", status: "cancelled" }, [
          outro,
          ["GRU", "SDU", "2026-12-17T19:00"],
        ]),
      ),
    ).toMatchObject(esperado);
  });

  it("G3: e-mail SEM código que muda o horário de um trecho → remarcação DESMARCADA", () => {
    const d = aUnica(email({}, [["SDU", "CGH", "2026-12-14T09:00"], VOLTA]));
    expect(d).toMatchObject({ kind: "update", bookingId: "b1", desmarcada: true });
  });

  it("G3: e-mail SEM código que traz um trecho a mais → remarcação DESMARCADA", () => {
    const d = aUnica(email({}, [IDA, VOLTA]), [passagem()], [VOOS[1]]);
    expect(d).toMatchObject({ kind: "update", bookingId: "b1", desmarcada: true });
    expect(d.mudanca?.entra).toHaveLength(1);
  });

  it("G4: nada cadastrado; compra + e-mail sem código com a ida em outro dia → a compra continua nova e marcada (a pergunta da linha 9 só vale contra passagem cadastrada)", () => {
    const d = decidir(
      [
        {
          ...email({ locator: "ABC123", amount: "800,00" }, [IDA, VOLTA], "compra"),
          receivedAt: "2026-11-01T10:00:00Z",
        },
        email({}, [["SDU", "CGH", "2026-12-15T07:00"], VOLTA], "outro"),
      ],
      [],
      [],
    );
    expect(d.find((x) => x.id === "compra")).toEqual({
      id: "compra",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
    expect(d.find((x) => x.id === "outro")).toMatchObject({ kind: "new", desmarcada: true });
    expect(d.find((x) => x.id === "outro")?.pergunta).toBeUndefined();
  });

  describe("M1: duas passagens cadastradas com o mesmo código", () => {
    const antiga = passagem({ id: "a0" });
    const voosDaAntiga = [
      { ...voo("a-ida", "SDU", "CGH", "2025-03-10T10:00:00.000Z"), booking_id: "a0" },
      { ...voo("a-volta", "CGH", "SDU", "2025-03-12T22:00:00.000Z"), booking_id: "a0" },
    ];
    const duas = (c: Candidate) =>
      decidir([c], [antiga, passagem()], [...voosDaAntiga, ...VOOS])[0];

    it("a remarcação vai para a que tem os trechos do e-mail (rota e dia), não para a de menor id", () => {
      const d = duas(email({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"], VOLTA]));
      expect(d).toMatchObject({ kind: "update", bookingId: "b1" });
      expect(d.mudanca?.muda.map((m) => m.id)).toEqual(["f-ida"]);
    });

    it("o cancelamento também", () => {
      const d = duas(email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA]));
      expect(d).toMatchObject({ kind: "cancel", bookingId: "b1" });
    });

    it("se o e-mail não bate com os trechos de nenhuma (ou bate com as duas), o app não escolhe: linha desmarcada, com aviso", () => {
      const d = duas(email({ locator: "ABC123" }, [["SDU", "CGH", "2027-05-01T09:00"]]));
      expect(d).toMatchObject({
        kind: "new",
        desmarcada: true,
        aviso: "Há mais de uma passagem cadastrada com o código ABC123: confira antes de importar.",
      });
    });
  });

  it("M2: passagem ativa + cancelamento (mais velho) + lembrete (mais novo), mesmo código → 'Já cadastrada', mas com o aviso do cancelamento", () => {
    const d = decidir([
      {
        ...email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA], "cancelamento"),
        receivedAt: "2026-12-01T10:00:00Z",
      },
      email({ locator: "ABC123" }, [IDA, VOLTA], "lembrete"),
    ]);
    expect(d.find((x) => x.id === "lembrete")).toMatchObject({
      kind: "duplicate",
      coveredBy: "b1",
      aviso: "Há um cancelamento anterior do código ABC123: confira antes de importar.",
    });
  });
});

// Linha nova aprovada pelo dono em 04/12 (registro M3 da revisão): e-mail mais antigo que
// a última mudança da passagem cadastrada não mexe nela sozinho. Vale para remarcação e
// cancelamento, inclusive com o mesmo código.
describe("e-mail mais antigo que a última mudança da passagem", () => {
  const AVISO = "E-mail mais antigo que a última mudança desta passagem: confira antes de aplicar.";
  // Os e-mails de exemplo são de 10/12 às 08:00.
  const mudadaDepois = new Map([["b1", "2026-12-11T09:00:00Z"]]);
  const mudadaAntes = new Map([["b1", "2026-12-09T09:00:00Z"]]);
  const com = (c: Candidate, alteradaEm: Map<string, string>) =>
    decideCandidates({ candidates: [c], bookings: [passagem()], flights: VOOS, alteradaEm })[0];
  const remarcacao = email({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"]]);
  const cancelamento = email({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA]);

  it("remarcação com o mesmo código → DESMARCADA, com aviso", () => {
    expect(com(remarcacao, mudadaDepois)).toMatchObject({
      kind: "update",
      bookingId: "b1",
      desmarcada: true,
      aviso: AVISO,
    });
  });

  it("cancelamento com o mesmo código, todos os trechos → DESMARCADO, com aviso", () => {
    expect(com(cancelamento, mudadaDepois)).toMatchObject({
      kind: "cancel",
      bookingId: "b1",
      desmarcada: true,
      aviso: AVISO,
    });
  });

  it("e-mail mais novo que a última mudança → continua marcado, sem esse aviso", () => {
    for (const c of [remarcacao, cancelamento]) {
      const d = com(c, mudadaAntes);
      expect(d.desmarcada).toBeUndefined();
      expect(d.aviso).toBeUndefined();
    }
  });

  it("o aviso se soma a outro aviso da linha", () => {
    const d = com(email({ locator: "ABC123", status: "cancelled" }, [VOLTA]), mudadaDepois);
    expect(d.aviso).toBe(`O e-mail mais novo cancela só um trecho: confira. ${AVISO}`);
  });

  it("e-mail que não muda nada continua 'Já cadastrada', sem aviso", () => {
    expect(com(email({ locator: "ABC123" }, [IDA]), mudadaDepois)).toEqual(JA_CADASTRADA);
  });
});
