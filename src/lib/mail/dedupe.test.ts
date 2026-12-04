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

  it("linha 6 (decisão 2): se o horário do lembrete difere do da compra da agência, vale o do e-mail mais novo, com pedido de conferência", () => {
    const unica = aUnica([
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
    expect(trechosDe(unica.junta!.draft)).toEqual([
      "SDU-CGH 2026-12-14T07:40",
      "CGH-SDU 2026-12-17T19:00",
    ]);
    expect(unica.junta!.draft.amount).toBe("800,00");
    expect(unica.junta!.aviso).toBe("Juntado por rota e dia; horário diferente: confira.");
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

  it("lembrete sem código e sem nome, no mesmo voo de duas compras: entra em uma só, e as compras não se juntam", () => {
    const d = decidir([
      email("compra-1", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [VOO]),
      email("compra-2", "2026-11-02T10:00", { locator: "BBB222", amount: "350,00" }, [VOO]),
      email("lembrete", "2026-12-12T08:00", {}, [VOO]),
    ]);
    const novas = d.filter((x) => x.kind === "new");
    expect(novas).toHaveLength(2);
    expect(novas.map((x) => (x.junta?.draft ?? null)?.amount ?? "350,00").sort()).toEqual([
      "350,00",
      "400,00",
    ]);
    // Nenhuma passagem juntada tem os dois códigos de compra.
    for (const x of novas)
      expect((x.junta?.de ?? []).filter((id) => id.startsWith("compra"))).toHaveLength(
        x.junta ? 1 : 0,
      );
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

  it("o cancelamento com o código de outra pessoa não cancela a minha compra", () => {
    const d = decidir([
      anaSemNome(),
      email("lembrete-bruno", "2026-11-02T10:05", { locator: "BBB222" }, [IDA]),
      email("cancel-bruno", "2026-11-03T10:00", { locator: "BBB222", status: "cancelled" }, [IDA]),
    ]);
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

  it("cancelamento sem código que serve para duas passagens ativas do mesmo voo: não cancela nenhuma; fica à parte, desmarcado", () => {
    const d = decidir([
      email("compra-1", "2026-11-01T10:00", { locator: "AAA111", amount: "400,00" }, [IDA]),
      email("compra-2", "2026-11-02T10:00", { locator: "BBB222", amount: "350,00" }, [IDA]),
      email("cancelamento", "2026-11-10T09:00", { status: "cancelled" }, [IDA]),
    ]);
    expect(d.map((x) => [x.id, x.kind, Boolean(x.junta), x.desmarcada ?? false])).toEqual([
      ["compra-1", "new", false, false],
      ["compra-2", "new", false, false],
      ["cancelamento", "new", false, true],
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
