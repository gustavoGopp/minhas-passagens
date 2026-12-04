// Tabela 114, aprovada pelo dono em 03/12 ("Aprovo as 7 tabelas e as decisões da
// importação"): nada cadastrado, e a mesma leitura do Gmail pega vários e-mails da
// mesma passagem. Uma linha da tabela = um teste com o número da linha. Mudar uma linha
// pede a aprovação do dono.
//
// Regra em uma frase: com vários e-mails da mesma passagem, o mais novo decide HORÁRIO e
// SITUAÇÃO só dos trechos que cita; VALOR e DATA DA COMPRA vêm do e-mail de compra;
// trecho que só o e-mail antigo cita continua.
//
// Passagem de exemplo (fictícia): ida SDU→CGH seg 14/12 07:00; volta CGH→SDU qui 17/12
// 19:00; R$ 800,00; comprada em 01/11.
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";

type Trecho = [origem: string, destino: string, partida: string, passageiro?: string];

const IDA: Trecho = ["SDU", "CGH", "2026-12-14T07:00"];
const VOLTA: Trecho = ["CGH", "SDU", "2026-12-17T19:00"];

function email(
  id: string,
  recebidoEm: string,
  campos: Partial<BookingDraft>,
  trechos: Trecho[],
): Candidate {
  return {
    id,
    receivedAt: `${recebidoEm}:00Z`,
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "G3",
      // Sem data de compra no texto, a leitura usa a data do e-mail.
      purchased_on: recebidoEm.slice(0, 10),
      ...campos,
      legs: trechos.map(([origin, destination, departure_local, passenger]) => ({
        airline: "G3",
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

const compra = (trechos: Trecho[] = [IDA, VOLTA], campos: Partial<BookingDraft> = {}) =>
  email("compra", "2026-11-01T10:00", { locator: "ABC123", amount: "800,00", ...campos }, trechos);

const decidir = (candidates: Candidate[]) =>
  decideCandidates({ candidates, bookings: [], flights: [] });

/** A única passagem que sobra para importar (as outras linhas são "já cadastrada"). */
function aUnica(candidates: Candidate[]) {
  const novas = decidir(candidates).filter((d) => d.kind !== "duplicate");
  expect(novas).toHaveLength(1);
  return novas[0];
}

const HA_CANCELAMENTO = (codigo: string) =>
  codigo
    ? `Há um cancelamento (código ${codigo}) que parece desta passagem: confira antes de importar.`
    : "Há um cancelamento sem código que parece desta passagem: confira antes de importar.";

const COMPANHIA_MUDOU =
  "A companhia mandou cancelamento ou remarcação desta viagem com outro código: confira antes de importar.";

const trechosDe = (d: BookingDraft) =>
  d.legs.map((l) => `${l.origin}-${l.destination} ${l.departure_local}`);

describe("tabela 114: vários e-mails da mesma passagem, nada cadastrado", () => {
  it("linha 1: compra (ida e volta, R$ 800) + lembrete de check-in da ida → uma passagem, ida e volta, R$ 800, comprada em 01/11", () => {
    const lembrete = email("lembrete", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]);
    const d = decidir([compra(), lembrete]);
    expect(d.map((x) => [x.id, x.kind, x.coveredBy])).toEqual([
      ["compra", "duplicate", "lembrete"],
      ["lembrete", "new", null],
    ]);
    const junta = d[1].junta!;
    expect(junta.de.sort()).toEqual(["compra", "lembrete"]);
    expect(trechosDe(junta.draft)).toEqual([
      "SDU-CGH 2026-12-14T07:00",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(junta.draft).toMatchObject({
      locator: "ABC123",
      amount: "800,00",
      purchased_on: "2026-11-01",
      status: "active",
    });
    expect(junta.aviso).toBeNull();
  });

  it("linha 2: compra + lembrete da ida + lembrete da volta → igual à linha 1", () => {
    const unica = aUnica([
      compra(),
      email("lembrete-ida", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]),
      email("lembrete-volta", "2026-12-15T08:00", { locator: "ABC123" }, [VOLTA]),
    ]);
    expect(unica.id).toBe("lembrete-volta");
    expect(trechosDe(unica.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-14T07:00",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(unica.junta!.draft).toMatchObject({ amount: "800,00", purchased_on: "2026-11-01" });
  });

  it("linha 3: compra de um trecho só (R$ 412) + lembrete do mesmo trecho → um trecho, R$ 412, data da compra do e-mail de compra", () => {
    const unica = aUnica([
      compra([IDA], { amount: "412,00" }),
      email("lembrete", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]),
    ]);
    expect(trechosDe(unica.junta!.draft)).toEqual(["SDU-CGH 2026-12-14T07:00"]);
    expect(unica.junta!.draft).toMatchObject({ amount: "412,00", purchased_on: "2026-11-01" });
  });

  it("linha 4: compra (ida e volta) + remarcação que cita os dois trechos (ida 09:00) → ida 09:00, volta 19:00, R$ 800, comprada em 01/11", () => {
    const unica = aUnica([
      compra(),
      email("remarcacao", "2026-11-20T15:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-14T09:00"],
        VOLTA,
      ]),
    ]);
    expect(trechosDe(unica.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-14T09:00",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(unica.junta!.draft).toMatchObject({ amount: "800,00", purchased_on: "2026-11-01" });
  });

  it("linha 5: agência (pedido, R$ 800) + confirmação da companhia (outro código, sem valor), mesmos horários → 2 trechos, R$ 800, vendedor = agência, código da companhia e pedido nas notas", () => {
    const unica = aUnica([
      email(
        "agencia",
        "2026-11-01T10:00",
        { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
        [IDA, VOLTA],
      ),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA, VOLTA]),
    ]);
    expect(unica.junta!.draft.legs).toHaveLength(2);
    expect(unica.junta!.draft).toMatchObject({
      locator: "ABC123",
      amount: "800,00",
      channel: "agency",
      seller: "Agência Fictícia",
      purchased_on: "2026-11-01",
    });
    expect(unica.junta!.draft.notes).toContain("PED998877");
    expect(unica.junta!.aviso).toBe("Juntado por voo igual, códigos diferentes.");
  });

  it("linha 6: agência (ida e volta, R$ 800) + lembrete da companhia só da ida (outro código) → uma passagem, ida e volta, R$ 800", () => {
    const unica = aUnica([
      email(
        "agencia",
        "2026-11-01T10:00",
        { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
        [IDA, VOLTA],
      ),
      email("lembrete", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]),
    ]);
    expect(trechosDe(unica.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-14T07:00",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(unica.junta!.draft).toMatchObject({ amount: "800,00", locator: "ABC123" });
    expect(unica.junta!.aviso).toBe("Juntado por voo igual, códigos diferentes.");
  });

  // Plano B, aprovado pelo dono em 04/12 ("Aprovo o plano B"): troca a segunda frase da
  // linha 6. Com códigos diferentes, o app só junta sozinho quando todos os trechos batem
  // em rota, dia e hora. Horário diferente: linha separada, desmarcada, com aviso.
  it("linha 6 (plano B de 04/12): se o horário do lembrete difere do da agência, não junta; o lembrete vem à parte, desmarcado, com aviso", () => {
    const d = decidir([
      email(
        "agencia",
        "2026-11-01T10:00",
        { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
        [IDA, VOLTA],
      ),
      email("lembrete", "2026-12-12T08:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-14T07:40"],
      ]),
    ]);
    expect(d).toEqual([
      { id: "agencia", kind: "new", bookingId: null, coveredBy: null },
      {
        id: "lembrete",
        kind: "new",
        bookingId: null,
        coveredBy: null,
        desmarcada: true,
        aviso: "Parece a mesma passagem do código PED998877: confira antes de importar.",
      },
    ]);
  });

  it("linha 7: compra (ida e volta) + cancelamento mais novo que cita os dois trechos → uma passagem cancelada, com R$ 800 e a data da compra, DESMARCADA", () => {
    const unica = aUnica([
      compra(),
      email("cancelamento", "2026-11-25T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(unica.kind).toBe("new");
    expect(unica.junta!.draft).toMatchObject({
      status: "cancelled",
      amount: "800,00",
      purchased_on: "2026-11-01",
    });
    expect(unica.junta!.draft.legs).toHaveLength(2);
    expect(unica.desmarcada).toBe(true);
  });
});

describe("proteções ao juntar e-mails com códigos diferentes", () => {
  const outra = (campos: Partial<BookingDraft>, trechos: Trecho[]) =>
    email("outra", "2026-11-02T10:00", { locator: "XYZ789", ...campos }, trechos);

  it("mesmo voo com nomes de passageiro diferentes não se junta", () => {
    const d = decidir([
      compra([["SDU", "CGH", "2026-12-14T07:00", "ANA FICTICIA"]]),
      outra({}, [["SDU", "CGH", "2026-12-14T07:00", "BRUNO FICTICIO"]]),
    ]);
    expect(d.map((x) => x.kind)).toEqual(["new", "new"]);
    expect(d.every((x) => !x.junta)).toBe(true);
  });

  it("dois e-mails do mesmo voo, cada um com o seu valor, não se juntam (são duas compras)", () => {
    const d = decidir([compra([IDA]), outra({ amount: "350,00" }, [IDA])]);
    expect(d.map((x) => x.kind)).toEqual(["new", "new"]);
  });

  it("companhias diferentes na mesma rota e hora não se juntam", () => {
    const d = decidir([compra([IDA]), outra({ airline: "LA" }, [IDA])]);
    expect(d.map((x) => x.kind)).toEqual(["new", "new"]);
  });

  it("fora de agência × companhia, horário diferente com código diferente não se junta", () => {
    const d = decidir([compra([IDA]), outra({}, [["SDU", "CGH", "2026-12-14T07:40"]])]);
    expect(d.map((x) => x.kind)).toEqual(["new", "new"]);
  });

  it("passagem sozinha continua como veio, sem 'junta'", () => {
    const d = decidir([compra()]);
    expect(d).toEqual([{ id: "compra", kind: "new", bookingId: null, coveredBy: null }]);
  });
});

// Revisão em sessão limpa do PR 148: um e-mail sem valor não pode servir de ponte entre
// duas passagens que, sozinhas, nunca se juntariam.
describe("e-mail 'ponte' não junta passagens diferentes", () => {
  const VOO: Trecho = ["SDU", "CGH", "2026-12-14T07:00"];

  it("duas pessoas no mesmo voo, compras separadas, e o lembrete de uma delas: continuam duas passagens", () => {
    const d = decidir([
      email("compra-ana", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [
        ["SDU", "CGH", "2026-12-14T07:00", "ANA FICTICIA"],
      ]),
      email("compra-bruno", "2026-11-02T10:00", { locator: "BBB222", amount: "350,00" }, [
        ["SDU", "CGH", "2026-12-14T07:00", "BRUNO FICTICIO"],
      ]),
      email("lembrete-ana", "2026-12-12T08:00", { locator: "AAA111" }, [VOO]),
    ]);
    expect(d.map((x) => [x.id, x.kind, x.coveredBy])).toEqual([
      ["compra-ana", "duplicate", "lembrete-ana"],
      ["compra-bruno", "new", null],
      ["lembrete-ana", "new", null],
    ]);
    expect(d[1].junta).toBeUndefined();
    expect(d[2].junta!.de.sort()).toEqual(["compra-ana", "lembrete-ana"]);
    expect(d[2].junta!.draft).toMatchObject({ locator: "AAA111", amount: "400,00" });
    expect(d[2].junta!.draft.legs.map((l) => l.passenger)).toEqual(["ANA FICTICIA"]);
  });

  it("cancelou e comprou de novo o mesmo voo: o lembrete do código novo não ressuscita a passagem cancelada", () => {
    const d = decidir([
      compra(),
      email("cancelamento", "2026-11-10T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
      email("lembrete-novo", "2026-12-12T08:00", { locator: "NOVO99" }, [IDA]),
    ]);
    expect(d.map((x) => [x.id, x.kind, x.coveredBy])).toEqual([
      ["compra", "duplicate", "cancelamento"],
      ["cancelamento", "new", null],
      ["lembrete-novo", "new", null],
    ]);
    expect(d[1].junta!.draft).toMatchObject({ status: "cancelled", amount: "800,00" });
    expect(d[2].junta).toBeUndefined();
  });

  it("lembrete sem código e sem nome, no mesmo voo de duas compras: não entra em nenhuma; fica à parte, desmarcado, com aviso (plano B)", () => {
    const d = decidir([
      email("compra-1", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [VOO]),
      email("compra-2", "2026-11-02T10:00", { locator: "BBB222", amount: "350,00" }, [VOO]),
      email("lembrete", "2026-12-12T08:00", {}, [VOO]),
    ]);
    expect(d).toEqual([
      { id: "compra-1", kind: "new", bookingId: null, coveredBy: null },
      { id: "compra-2", kind: "new", bookingId: null, coveredBy: null },
      {
        id: "lembrete",
        kind: "new",
        bookingId: null,
        coveredBy: null,
        desmarcada: true,
        aviso: "Parece a mesma passagem de mais de uma linha: confira antes de importar.",
      },
    ]);
  });
});

// Segunda revisão em sessão limpa do PR 148.
describe("agência + companhia, e depois outro e-mail da companhia", () => {
  const agencia = (trechos: Trecho[]) =>
    email(
      "agencia",
      "2026-11-01T10:00",
      { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
      trechos,
    );

  it("agência + companhia + cancelamento da companhia → uma passagem cancelada, com R$ 800, desmarcada", () => {
    const unica = aUnica([
      agencia([IDA, VOLTA]),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA, VOLTA]),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(unica.junta!.de.sort()).toEqual(["agencia", "cancelamento", "companhia"]);
    expect(unica.junta!.draft).toMatchObject({ status: "cancelled", amount: "800,00" });
    expect(unica.desmarcada).toBe(true);
  });

  it("agência (só ida) + companhia + remarcação da companhia para outro dia → uma passagem, no dia novo, com R$ 800", () => {
    const unica = aUnica([
      agencia([IDA]),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA]),
      email("remarcacao", "2026-11-20T09:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-15T09:00"],
      ]),
    ]);
    expect(trechosDe(unica.junta!.draft)).toEqual(["SDU-CGH 2026-12-15T09:00"]);
    expect(unica.junta!.draft).toMatchObject({ amount: "800,00", locator: "ABC123" });
  });
});

describe("e-mail sem código", () => {
  it("duas compras com valor, de companhias e horários diferentes, não se juntam só porque uma não tem código", () => {
    const d = decidir([
      email("gol", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [IDA]),
      email("latam", "2026-11-02T10:00", { airline: "LA", amount: "350,00" }, [
        ["SDU", "CGH", "2026-12-14T18:30"],
      ]),
    ]);
    expect(d.map((x) => x.kind)).toEqual(["new", "new"]);
    expect(d.every((x) => !x.junta)).toBe(true);
  });

  it("mesma companhia, mesmos trechos e só um com valor: juntam (lembrete sem código da própria passagem)", () => {
    const unica = aUnica([compra(), email("lembrete", "2026-12-12T08:00", {}, [IDA, VOLTA])]);
    expect(unica.junta!.draft).toMatchObject({ locator: "ABC123", amount: "800,00" });
  });

  it("itinerário sem código não ressuscita a passagem cancelada: entra na compra nova do mesmo voo", () => {
    const d = decidir([
      compra(),
      email("cancelamento", "2026-11-10T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
      email("compra-nova", "2026-11-11T10:00", { locator: "NOVO99", amount: "900,00" }, [
        IDA,
        VOLTA,
      ]),
      email("itinerario", "2026-12-01T10:00", {}, [IDA, VOLTA]),
    ]);
    const novas = d.filter((x) => x.kind === "new");
    expect(
      novas
        .map((x) => [x.junta!.draft.locator, x.junta!.draft.status, x.junta!.draft.amount])
        .sort(),
    ).toEqual([
      ["ABC123", "cancelled", "800,00"],
      ["NOVO99", "active", "900,00"],
    ]);
    expect(novas.find((x) => x.junta!.draft.locator === "NOVO99")!.junta!.de.sort()).toEqual([
      "compra-nova",
      "itinerario",
    ]);
  });

  it("cancelamento sem código, com os mesmos trechos, cancela a passagem ativa", () => {
    const unica = aUnica([
      compra(),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA, VOLTA]),
    ]);
    expect(unica.junta!.draft).toMatchObject({
      status: "cancelled",
      amount: "800,00",
      locator: "ABC123",
    });
  });
});

describe("a ordem em que os e-mails chegam à função não muda o resultado", () => {
  it("mesmos e-mails, em ordem inversa: mesmas passagens", () => {
    const emails = [
      compra(),
      email("lembrete", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]),
      email("outra", "2026-11-02T10:00", { locator: "XYZ789", amount: "350,00" }, [IDA]),
    ];
    const ver = (lista: Candidate[]) =>
      decidir(lista)
        .map((x) => [x.id, x.kind, x.coveredBy, x.junta?.de.slice().sort().join("+") ?? ""])
        .sort();
    expect(ver([...emails].reverse())).toEqual(ver(emails));
  });
});

// Terceira revisão em sessão limpa do PR 148: uma passagem tem no máximo um código de
// companhia. E-mail com o código de outra compra não entra, mesmo sem valor e no mesmo voo.
describe("uma passagem tem no máximo um código de companhia", () => {
  const anaSemNome = () =>
    email("compra-ana", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [IDA]);

  it("reserva sem valor e depois pagamento, com outro código, no mesmo voo: são duas passagens", () => {
    const d = decidir([
      anaSemNome(),
      email("reserva-bruno", "2026-11-02T10:05", { locator: "BBB222" }, [IDA]),
      email("pagamento-bruno", "2026-11-02T10:06", { locator: "BBB222", amount: "350,00" }, [IDA]),
    ]);
    const novas = d.filter((x) => x.kind === "new");
    expect(novas.map((x) => (x.junta?.draft ?? null)?.amount ?? "400,00").sort()).toEqual([
      "350,00",
      "400,00",
    ]);
    expect(d.find((x) => x.id === "compra-ana")).toMatchObject({ kind: "new" });
    expect(d.find((x) => x.id === "compra-ana")!.junta).toBeUndefined();
  });

  it("o cancelamento com o código de outra pessoa não cancela nem desmarca a minha compra", () => {
    const d = decidir([
      anaSemNome(),
      email("lembrete-bruno", "2026-11-02T10:05", { locator: "BBB222" }, [IDA]),
      email("cancel-bruno", "2026-11-03T10:00", { locator: "BBB222", status: "cancelled" }, [IDA]),
    ]);
    // Um cancelamento com o código de companhia BBB222 nunca é da reserva AAA111
    // (6ª revisão): a compra continua marcada, sem aviso.
    expect(d.find((x) => x.id === "compra-ana")).toEqual({
      id: "compra-ana",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
    expect(d.find((x) => x.id === "cancel-bruno")!.junta!.draft.status).toBe("cancelled");
  });

  const agencia = () =>
    email(
      "agencia",
      "2026-11-01T10:00",
      { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
      [IDA, VOLTA],
    );
  const companhia = () =>
    email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA, VOLTA]);

  it("a confirmação da companhia vai para a compra da agência, não para uma compra direta mais antiga do mesmo voo", () => {
    const d = decidir([
      email("direta", "2026-10-20T10:00", { locator: "XYZ789", amount: "300,00" }, [IDA]),
      agencia(),
      companhia(),
    ]);
    expect(d.find((x) => x.id === "direta")).toEqual({
      id: "direta",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
    const junta = d.find((x) => x.id === "companhia")!.junta!;
    expect(junta.de.sort()).toEqual(["agencia", "companhia"]);
    expect(junta.draft).toMatchObject({ locator: "ABC123", amount: "800,00" });
  });

  it("e o cancelamento da companhia cancela a passagem da agência, não a compra direta", () => {
    const d = decidir([
      email("direta", "2026-10-20T10:00", { locator: "XYZ789", amount: "300,00" }, [IDA, VOLTA]),
      agencia(),
      companhia(),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(d.find((x) => x.id === "direta")!.junta).toBeUndefined();
    expect(d.find((x) => x.id === "direta")!.kind).toBe("new");
    const junta = d.find((x) => x.id === "cancelamento")!.junta!;
    expect(junta.de.sort()).toEqual(["agencia", "cancelamento", "companhia"]);
    expect(junta.draft).toMatchObject({ status: "cancelled", amount: "800,00" });
  });
});

describe("e-mail sem código: avisos e cancelamentos", () => {
  it("mesma rota e dia, horário diferente: junta, mas pede conferência", () => {
    const unica = aUnica([
      compra([IDA]),
      email("sem-codigo", "2026-12-01T10:00", {}, [["SDU", "CGH", "2026-12-14T18:30"]]),
    ]);
    expect(trechosDe(unica.junta!.draft)).toEqual(["SDU-CGH 2026-12-14T18:30"]);
    expect(unica.junta!.aviso).toBe("Juntado por rota e dia; horário diferente: confira.");
  });

  it("cancelamento sem código que serve para duas passagens ativas do mesmo voo: não cancela nenhuma; as três linhas vêm desmarcadas, as compras com aviso", () => {
    const d = decidir([
      email("compra-1", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [IDA]),
      email("compra-2", "2026-11-02T10:00", { locator: "BBB222", amount: "350,00" }, [IDA]),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA]),
    ]);
    expect(d.map((x) => [x.id, x.kind, Boolean(x.junta), x.desmarcada ?? false, x.aviso])).toEqual([
      ["compra-1", "new", false, true, HA_CANCELAMENTO("")],
      ["compra-2", "new", false, true, HA_CANCELAMENTO("")],
      ["cancelamento", "new", false, true, undefined],
    ]);
  });

  it("cancelou, comprou de novo e cancelou de novo sem código: o segundo cancelamento vai para a compra nova", () => {
    const d = decidir([
      compra(),
      email("cancelamento-1", "2026-11-10T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
      email("compra-nova", "2026-11-11T10:00", { locator: "NOVO99", amount: "900,00" }, [
        IDA,
        VOLTA,
      ]),
      email("cancelamento-2", "2026-11-12T09:00", { status: "cancelled" }, [IDA, VOLTA]),
    ]);
    const nova = d.find((x) => x.id === "cancelamento-2")!;
    expect(nova.junta!.de.sort()).toEqual(["cancelamento-2", "compra-nova"]);
    expect(nova.junta!.draft).toMatchObject({ locator: "NOVO99", status: "cancelled" });
  });
});

// Fora da tabela. Decisão do dono de 04/12 (opção "d"): agência COM valor + companhia COM
// valor, com todos os trechos iguais em rota, dia e hora. Nada se junta nem se duplica
// sem ele escolher.
describe("agência com valor + companhia com valor, mesmos voos (decisão do dono de 04/12)", () => {
  it("aparecem as duas linhas: a da agência marcada; a da companhia desmarcada, com aviso", () => {
    const d = decidir([
      email(
        "agencia",
        "2026-11-01T10:00",
        { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
        [IDA, VOLTA],
      ),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123", amount: "800,00" }, [IDA, VOLTA]),
    ]);
    expect(d).toEqual([
      { id: "agencia", kind: "new", bookingId: null, coveredBy: null },
      {
        id: "companhia",
        kind: "new",
        bookingId: null,
        coveredBy: null,
        desmarcada: true,
        aviso: "Parece a mesma passagem da agência: confira antes de importar.",
      },
    ]);
  });

  it("com um trecho em horário diferente, ou sem agência, não há aviso: são duas compras", () => {
    const dois = (segundo: Candidate) =>
      decidir([
        email(
          "a",
          "2026-11-01T10:00",
          { locator: "PED998877", amount: "800,00", channel: "agency" },
          [IDA],
        ),
        segundo,
      ]);
    expect(
      dois(
        email("b", "2026-11-01T10:05", { locator: "ABC123", amount: "800,00" }, [
          ["SDU", "CGH", "2026-12-14T09:00"],
        ]),
      )[1],
    ).toEqual({ id: "b", kind: "new", bookingId: null, coveredBy: null });
    expect(
      decidir([
        compra([IDA]),
        email("b", "2026-11-02T10:00", { locator: "XYZ789", amount: "350,00" }, [IDA]),
      ])[1],
    ).toEqual({ id: "b", kind: "new", bookingId: null, coveredBy: null });
  });
});

// Quarta revisão em sessão limpa do PR 148, já no plano B (aprovado pelo dono em 04/12):
// com códigos diferentes, o app só junta sozinho pedido de agência × código de companhia,
// com candidata única e todos os trechos batendo. No resto, a linha sem valor que parece
// a mesma passagem vem à parte, desmarcada, com aviso.
describe("plano B: códigos diferentes não se juntam sozinhos fora de agência × companhia com candidata única", () => {
  const agencia = (campos: Partial<BookingDraft> = {}) =>
    email(
      "agencia",
      "2026-11-01T10:00",
      {
        locator: "PED998877",
        amount: "800,00",
        channel: "agency",
        seller: "Agência Fictícia",
        ...campos,
      },
      [IDA, VOLTA],
    );
  const PARECE = (codigo: string) =>
    `Parece a mesma passagem do código ${codigo}: confira antes de importar.`;

  it("dois lembretes de códigos diferentes para a mesma agência (um é de outra pessoa): nenhum entra; o cancelamento do outro não mexe na passagem da agência", () => {
    const d = decidir([
      agencia(),
      email("lembrete-outro", "2026-12-11T08:00", { locator: "XYZ789" }, [IDA]),
      email("lembrete-certo", "2026-12-12T08:00", { locator: "ABC123" }, [IDA]),
      email("cancel-outro", "2026-12-13T08:00", { locator: "XYZ789", status: "cancelled" }, [IDA]),
    ]);
    // A passagem da agência continua inteira (ida e volta, R$ 800). O cancelamento é da
    // companhia (XYZ789) e pode ser desta compra de agência: ela vem desmarcada, com aviso.
    expect(d.find((x) => x.id === "agencia")).toEqual({
      id: "agencia",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: HA_CANCELAMENTO("XYZ789"),
    });
    // O lembrete ABC123 tem outro código de companhia: o cancelamento XYZ789 não é dele.
    expect(d.find((x) => x.id === "lembrete-certo")).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: PARECE("PED998877"),
    });
    const outro = d.find((x) => x.id === "cancel-outro")!;
    expect(outro.junta!.de.sort()).toEqual(["cancel-outro", "lembrete-outro"]);
    expect(outro.junta!.draft.status).toBe("cancelled");
    expect(outro.desmarcada).toBe(true);
  });

  it("compra + remarcação para outro dia + e-mail sem código do dia antigo: o e-mail antigo não devolve o trecho velho", () => {
    const d = decidir([
      compra([IDA]),
      email("remarcacao", "2026-11-10T10:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-15T09:00"],
      ]),
      email("sem-codigo", "2026-12-12T08:00", {}, [IDA]),
    ]);
    expect(trechosDe(d.find((x) => x.id === "remarcacao")!.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-15T09:00",
    ]);
    expect(d.find((x) => x.id === "sem-codigo")).toEqual({
      id: "sem-codigo",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: PARECE("ABC123"),
    });
  });

  it("compra + cancelamento só da volta + e-mail sem código com ida e volta: a volta cancelada não volta", () => {
    const d = decidir([
      compra(),
      email("cancelamento", "2026-11-25T09:00", { locator: "ABC123", status: "cancelled" }, [
        VOLTA,
      ]),
      email("sem-codigo", "2026-12-01T10:00", {}, [IDA, VOLTA]),
    ]);
    expect(trechosDe(d.find((x) => x.id === "cancelamento")!.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-14T07:00",
    ]);
    expect(d.find((x) => x.id === "sem-codigo")).toMatchObject({
      kind: "new",
      desmarcada: true,
      // O e-mail cita a volta, que foi cancelada: o aviso diz isso (6ª revisão, item 2).
      aviso: HA_CANCELAMENTO("ABC123"),
    });
  });

  it("compra direta de outra pessoa nos mesmos voos de uma agência que já tem o código da companhia: sem aviso falso", () => {
    const d = decidir([
      email("direta", "2026-10-20T10:00", { locator: "XYZ789", amount: "300,00" }, [IDA, VOLTA]),
      agencia(),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA, VOLTA]),
    ]);
    expect(d.find((x) => x.id === "direta")).toEqual({
      id: "direta",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
  });

  it("código fora do padrão de 6 letras ou números vale como número de pedido, mesmo sem o canal 'agência' (registro de decisão)", () => {
    const unica = aUnica([
      email("pedido", "2026-11-01T10:00", { locator: "LA123456789", amount: "400,00" }, [IDA]),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA]),
    ]);
    expect(unica.junta!.draft).toMatchObject({ locator: "ABC123", amount: "400,00" });
    expect(unica.junta!.draft.notes).toContain("LA123456789");
  });
});

// Pendência do PR 148: achado pelo sorteio mais largo do teste de propriedade. A agência
// e a companhia só se juntam se a passagem juntada não ficar com dois trechos da mesma
// rota em dias diferentes.
describe("agência × companhia com a ida em dias diferentes", () => {
  it("não junta (a passagem ficaria com duas idas): a linha da agência, sem valor, vem à parte, desmarcada, com aviso", () => {
    const d = decidir([
      email("compra", "2026-11-03T10:00", { locator: "AAA111", amount: "350,00" }, [
        ["SDU", "CGH", "2026-12-15T09:00"],
      ]),
      email("volta", "2026-11-04T11:00", { locator: "AAA111" }, [VOLTA]),
      email("agencia", "2026-11-04T11:05", { locator: "PED111222", channel: "agency" }, [
        VOLTA,
        ["SDU", "CGH", "2026-12-14T18:30"],
      ]),
    ]);
    const daCompanhia = d.find((x) => x.id === "volta")!;
    expect(daCompanhia.junta!.de.sort()).toEqual(["compra", "volta"]);
    expect(trechosDe(daCompanhia.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-15T09:00",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(d.find((x) => x.id === "agencia")).toEqual({
      id: "agencia",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: COMPANHIA_MUDOU,
    });
  });

  // 1ª revisão do PR 151: a recusa não pode deixar a linha da agência marcada com a data
  // velha, sem aviso.
  it("companhia + remarcação da ida para outro dia + e-mail da agência (com valor) que chega depois, com a data velha: a linha da agência vem desmarcada, com aviso", () => {
    const d = decidir([
      email("companhia", "2026-11-01T10:00", { locator: "ABC123" }, [IDA]),
      email("remarcacao", "2026-11-05T10:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-15T09:00"],
      ]),
      email(
        "agencia",
        "2026-11-06T10:00",
        { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
        [IDA],
      ),
    ]);
    expect(d.find((x) => x.id === "agencia")).toEqual({
      id: "agencia",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: COMPANHIA_MUDOU,
    });
    expect(d.find((x) => x.id === "remarcacao")).toMatchObject({ kind: "new", desmarcada: true });
  });
});

describe("decisão do dono de 04/12, reforço da quarta revisão: a companhia com valor depois cancela ou remarca", () => {
  const AVISO_AGENCIA =
    "A companhia mandou cancelamento ou remarcação desta viagem com outro código: confira antes de importar.";
  const base = () => [
    email(
      "agencia",
      "2026-11-01T10:00",
      { locator: "PED998877", amount: "800,00", channel: "agency", seller: "Agência Fictícia" },
      [IDA, VOLTA],
    ),
    email("companhia", "2026-11-01T10:05", { locator: "ABC123", amount: "800,00" }, [IDA, VOLTA]),
  ];

  it("companhia cancela: a linha da agência não entra como ativa sem aviso; vem desmarcada", () => {
    const d = decidir([
      ...base(),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(d.find((x) => x.id === "agencia")).toEqual({
      id: "agencia",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: AVISO_AGENCIA,
    });
    expect(d.find((x) => x.id === "cancelamento")).toMatchObject({ kind: "new", desmarcada: true });
  });

  it("companhia remarca: as duas linhas vêm desmarcadas, com aviso (nada duplica sem o dono escolher)", () => {
    const d = decidir([
      ...base(),
      email("remarcacao", "2026-11-20T09:00", { locator: "ABC123" }, [
        ["SDU", "CGH", "2026-12-14T09:00"],
        VOLTA,
      ]),
    ]);
    expect(d.find((x) => x.id === "agencia")).toMatchObject({
      desmarcada: true,
      aviso: AVISO_AGENCIA,
    });
    expect(d.find((x) => x.id === "remarcacao")).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: "Parece a mesma passagem da agência: confira antes de importar.",
    });
  });
});

// Quinta revisão em sessão limpa do PR 148: o avesso do plano B. Um cancelamento que não
// é juntado (códigos diferentes, empate) não pode deixar a passagem parecida entrar
// ativa, marcada e sem aviso.
describe("há um cancelamento no lote que parece de outra linha: ela vem desmarcada, com aviso", () => {
  const agencia = (trechos: Trecho[] = [IDA, VOLTA], campos: Partial<BookingDraft> = {}) =>
    email(
      "agencia",
      "2026-11-01T10:00",
      {
        locator: "PED998877",
        amount: "800,00",
        channel: "agency",
        seller: "Agência Fictícia",
        ...campos,
      },
      trechos,
    );
  const IDA_0740: Trecho = ["SDU", "CGH", "2026-12-14T07:40"];
  const linha = (d: ReturnType<typeof decidir>, id: string) => d.find((x) => x.id === id)!;

  it("agência + companhia com horário diferente + cancelamento da companhia", () => {
    const d = decidir([
      agencia(),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA_0740, VOLTA]),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA_0740,
        VOLTA,
      ]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({
      desmarcada: true,
      aviso: HA_CANCELAMENTO("ABC123"),
    });
    expect(linha(d, "agencia").junta).toBeUndefined();
    expect(linha(d, "cancelamento")).toMatchObject({ kind: "new", desmarcada: true });
  });

  it("agência + companhia + lembrete de outra pessoa (empate) + cancelamento da companhia", () => {
    const d = decidir([
      agencia(),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA, VOLTA]),
      email("lembrete-outro", "2026-11-02T10:00", { locator: "XYZ789" }, [IDA, VOLTA]),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({
      desmarcada: true,
      aviso: HA_CANCELAMENTO("ABC123"),
    });
    expect(linha(d, "lembrete-outro")).toMatchObject({ desmarcada: true });
  });

  it("agência + lembrete com horário diferente + cancelamento sem código", () => {
    const d = decidir([
      agencia([IDA]),
      email("lembrete", "2026-12-10T08:00", { locator: "ABC123" }, [IDA_0740]),
      email("cancelamento", "2026-12-11T08:00", { status: "cancelled" }, [IDA_0740]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({ desmarcada: true, aviso: HA_CANCELAMENTO("") });
    expect(linha(d, "lembrete")).toMatchObject({ desmarcada: true });
    expect(linha(d, "cancelamento")).toMatchObject({ kind: "new", desmarcada: true });
  });

  it("agência com valor + companhia com valor + cancelamento sem código", () => {
    const d = decidir([
      agencia(),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123", amount: "800,00" }, [IDA, VOLTA]),
      email("cancelamento", "2026-11-20T09:00", { status: "cancelled" }, [IDA, VOLTA]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({ desmarcada: true, aviso: HA_CANCELAMENTO("") });
    expect(linha(d, "companhia")).toMatchObject({ desmarcada: true });
  });

  it("agência + cancelamento da companhia, sem a confirmação no lote", () => {
    const d = decidir([
      agencia(),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({
      desmarcada: true,
      aviso: HA_CANCELAMENTO("ABC123"),
    });
  });

  it("compra feita DEPOIS do cancelamento (cancelou e comprou de novo) não leva o aviso", () => {
    const d = decidir([
      compra(),
      email("cancelamento", "2026-11-10T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
      email("compra-nova", "2026-11-11T10:00", { locator: "NOVO99", amount: "900,00" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(linha(d, "compra-nova")).toEqual({
      id: "compra-nova",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
  });

  it("cancelamento de UM trecho pela companhia, com a agência não juntada (horário diferente): a agência vem desmarcada, com aviso", () => {
    const d = decidir([
      agencia(),
      email("companhia", "2026-11-01T10:05", { locator: "ABC123" }, [IDA_0740, VOLTA]),
      email("cancelamento", "2026-11-20T09:00", { locator: "ABC123", status: "cancelled" }, [
        VOLTA,
      ]),
    ]);
    expect(linha(d, "agencia")).toMatchObject({
      desmarcada: true,
      aviso: HA_CANCELAMENTO("ABC123"),
    });
    expect(linha(d, "agencia").junta).toBeUndefined();
  });

  it("cancelei e comprei de novo, e o e-mail do cancelamento chegou minutos DEPOIS da compra nova: a compra nova fica marcada, sem aviso", () => {
    const d = decidir([
      compra(),
      email("compra-nova", "2026-11-10T08:55", { locator: "NOVO99", amount: "900,00" }, [
        IDA,
        VOLTA,
      ]),
      email("cancelamento", "2026-11-10T09:00", { locator: "ABC123", status: "cancelled" }, [
        IDA,
        VOLTA,
      ]),
    ]);
    expect(linha(d, "compra-nova")).toEqual({
      id: "compra-nova",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
  });

  it("com nomes de passageiro diferentes, o cancelamento de outra pessoa não desmarca a minha compra", () => {
    const d = decidir([
      compra([["SDU", "CGH", "2026-12-14T07:00", "ANA FICTICIA"]]),
      email("cancel-bruno", "2026-11-03T10:00", { locator: "BBB222", status: "cancelled" }, [
        ["SDU", "CGH", "2026-12-14T07:00", "BRUNO FICTICIO"],
      ]),
    ]);
    expect(linha(d, "compra")).toEqual({
      id: "compra",
      kind: "new",
      bookingId: null,
      coveredBy: null,
    });
  });
});

describe("e-mails sem código entre si", () => {
  it("compra + cancelamento sem código + e-mail sem código mais novo: o cancelamento entra na compra; o e-mail novo não a reativa", () => {
    const d = decidir([
      compra(),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA, VOLTA]),
      email("sem-codigo", "2026-12-12T08:00", {}, [IDA, VOLTA]),
    ]);
    const cancelada = d.find((x) => x.id === "cancelamento")!;
    expect(cancelada.junta!.de.sort()).toEqual(["cancelamento", "compra"]);
    expect(cancelada.junta!.draft).toMatchObject({ status: "cancelled", amount: "800,00" });
    // E o e-mail novo, sem código e sem valor, não vira uma passagem marcada sem aviso.
    expect(d.find((x) => x.id === "sem-codigo")).toEqual({
      id: "sem-codigo",
      kind: "new",
      bookingId: null,
      coveredBy: null,
      desmarcada: true,
      aviso: HA_CANCELAMENTO("ABC123"),
    });
  });

  // Pendência do PR 148 (opção B do dono, 04/12): "um e-mail nunca puxa candidata mais
  // nova". O mais novo, na vez dele, enxerga o mais velho.
  it("dois lembretes sem código e sem valor, sem a compra no lote: uma linha só, marcada", () => {
    const unica = aUnica([
      email("lembrete-1", "2026-12-10T08:00", {}, [IDA]),
      email("lembrete-2", "2026-12-12T08:00", {}, [IDA]),
    ]);
    expect(unica.id).toBe("lembrete-2");
    expect(unica.junta!.de.sort()).toEqual(["lembrete-1", "lembrete-2"]);
    expect(unica.desmarcada).toBeUndefined();
    expect(unica.aviso).toBeUndefined();
  });

  // 1ª revisão do PR 151: sem código e sem valor só se juntam pelo MESMO voo. Em horários
  // diferentes podem ser dois voos de verdade; juntando, um sumiria da lista.
  it("dois e-mails sem código e sem valor, mesma rota e dia, horários diferentes: continuam duas linhas", () => {
    const d = decidir([
      email("manha", "2026-12-10T08:00", {}, [IDA]),
      email("noite", "2026-12-12T08:00", {}, [["SDU", "CGH", "2026-12-14T18:30"]]),
    ]);
    expect(d.map((x) => [x.id, x.kind, Boolean(x.junta)])).toEqual([
      ["manha", "new", false],
      ["noite", "new", false],
    ]);
  });

  // Regressões achadas na 7ª revisão, no commit 0fc7f5b (vistas falhar nele).
  it("compra SEM código + cancelamento sem código + e-mail sem código mais novo: a passagem fica cancelada; o e-mail novo não a reativa", () => {
    const d = decidir([
      email("compra-sem-codigo", "2026-11-01T10:00", { amount: "800,00" }, [IDA]),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA]),
      email("sem-codigo", "2026-12-12T08:00", {}, [IDA]),
    ]);
    const cancelada = d.find((x) => x.id === "cancelamento")!;
    expect(cancelada.junta!.de.sort()).toEqual(["cancelamento", "compra-sem-codigo"]);
    expect(cancelada.junta!.draft).toMatchObject({ status: "cancelled", amount: "800,00" });
    expect(cancelada.desmarcada).toBe(true);
    expect(d.find((x) => x.id === "sem-codigo")).toMatchObject({
      kind: "new",
      desmarcada: true,
      aviso: HA_CANCELAMENTO(""),
    });
    expect(d.find((x) => x.id === "sem-codigo")!.junta).toBeUndefined();
  });

  it("lembrete sem código + cancelamento sem código + lembrete sem código mais novo: o cancelamento não é desfeito", () => {
    const d = decidir([
      email("lembrete-1", "2026-11-05T10:00", {}, [IDA]),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA]),
      email("lembrete-2", "2026-12-12T08:00", {}, [IDA]),
    ]);
    const marcadasEAtivas = d.filter(
      (x) => x.kind === "new" && !x.desmarcada && (x.junta?.draft.status ?? "active") === "active",
    );
    expect(marcadasEAtivas).toEqual([]);
  });

  it("duas compras sem código do mesmo voo + lembrete sem código mais novo: empate, o lembrete fica à parte", () => {
    const d = decidir([
      email("compra-1", "2026-11-01T10:00", { amount: "400,00" }, [IDA]),
      email("compra-2", "2026-11-02T10:00", { amount: "350,00" }, [IDA]),
      email("lembrete", "2026-12-12T08:00", {}, [IDA]),
    ]);
    expect(d.every((x) => !x.junta)).toBe(true);
    expect(d.find((x) => x.id === "lembrete")).toMatchObject({ kind: "new", desmarcada: true });
  });

  it("cancelamento sem código + e-mail sem código mais novo, sem a compra no lote: o cancelamento não some dentro do e-mail novo", () => {
    const d = decidir([
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA]),
      email("sem-codigo", "2026-12-12T08:00", {}, [IDA]),
    ]);
    expect(d.map((x) => [x.id, x.kind, Boolean(x.junta), x.desmarcada ?? false])).toEqual([
      ["cancelamento", "new", false, true],
      ["sem-codigo", "new", false, true],
    ]);
  });

  it("compra + dois lembretes sem código: os dois entram na compra (um não atrapalha o outro)", () => {
    const unica = aUnica([
      compra(),
      email("lembrete-1", "2026-12-10T08:00", {}, [IDA]),
      email("lembrete-2", "2026-12-12T08:00", {}, [IDA, VOLTA]),
    ]);
    expect(unica.junta!.de.sort()).toEqual(["compra", "lembrete-1", "lembrete-2"]);
    expect(unica.junta!.draft).toMatchObject({
      locator: "ABC123",
      amount: "800,00",
      status: "active",
    });
  });
});

// Fora da tabela 114. Segue a linha 5 da tabela 115 (um e-mail só mexe nos trechos que
// cita; o que cancela vem desmarcado).
describe("cancelamento que cita só um dos trechos, nada cadastrado", () => {
  it("não cancela a passagem inteira: o trecho citado sai, com nota, e a linha vem desmarcada com aviso", () => {
    const unica = aUnica([
      compra(),
      email("cancelamento", "2026-11-25T09:00", { locator: "ABC123", status: "cancelled" }, [
        VOLTA,
      ]),
    ]);
    expect(unica.junta!.draft.status).toBe("active");
    expect(trechosDe(unica.junta!.draft)).toEqual(["SDU-CGH 2026-12-14T07:00"]);
    expect(unica.junta!.draft.notes).toMatch(/CGH → SDU.*17\/12\/2026.*cancelado/);
    expect(unica.junta!.aviso).toBe("O e-mail mais novo cancela só um trecho: confira.");
    expect(unica.desmarcada).toBe(true);
  });
});
