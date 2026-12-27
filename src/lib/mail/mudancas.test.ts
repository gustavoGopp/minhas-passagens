// Linhas 6 a 8 da tabela da quarta entrega (parte 2), aprovada pelo dono em 23/12/2026 no
// chat do projeto. O app avisa e mostra; o horário só muda quando a pessoa confirma.
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";
import { mudancasDeVoo, novasParaAvisar, type EmailImportado } from "./mudancas";

const AGORA = "2027-01-10T15:00:00Z";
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
const voo = (id: string, origin: string, destination: string, local: string): FlightRow => ({
  id,
  booking_id: "b1",
  airline: "G3",
  flight_number: null,
  origin,
  destination,
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const VOOS = [
  voo("f-ida", "SDU", "CGH", "2027-01-18T07:00"),
  voo("f-volta", "CGH", "SDU", "2027-01-21T19:00"),
];
type Trecho = [string, string, string];
const IDA: Trecho = ["SDU", "CGH", "2027-01-18T07:00"];
const VOLTA: Trecho = ["CGH", "SDU", "2027-01-21T19:00"];
const TARDE: Trecho = ["CGH", "SDU", "2027-01-21T20:30"];

/** `classe`: o que o assunto diz que o e-mail é (mail_messages.class). */
function email(
  campos: Partial<BookingDraft>,
  trechos: Trecho[],
  id = "e1",
  classe = "confirmation",
): Candidate & { classe: string } {
  return {
    id,
    classe,
    receivedAt: `2027-01-10T1${id.slice(1)}:00:00Z`,
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "G3",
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
function ler(
  candidates: (Candidate & { classe: string })[],
  over: {
    now?: string;
    bookings?: BookingRow[];
    flights?: FlightRow[];
    alteradaEm?: Map<string, string>;
    importados?: EmailImportado[];
  } = {},
) {
  const flights = over.flights ?? VOOS;
  const bookings = over.bookings ?? [passagem()];
  const decisions = decideCandidates({
    candidates,
    bookings,
    flights,
    alteradaEm: over.alteradaEm,
  });
  const mudancas = mudancasDeVoo({
    decisions,
    candidates,
    bookings,
    flights,
    alteradaEm: over.alteradaEm ?? new Map(),
    importados: over.importados ?? [],
    now: over.now ?? AGORA,
  });
  return { mudancas, novas: novasParaAvisar(decisions, mudancas) };
}
const COM_CODIGO = { locator: "ABC123" };

describe("a companhia muda o voo por e-mail", () => {
  it("linha 6: o voo de 21/01 passa de 19h para 20h30 → 'Seu voo mudou', com antes e depois", () => {
    const { mudancas, novas } = ler([email(COM_CODIGO, [TARDE])]);
    expect(mudancas).toEqual([
      {
        key: "voo-mudou:f-volta:2027-01-21T20:30",
        // Linha 15 da tabela "Compra protegida" (24/12/2026).
        direito:
          "Mudou mais de 30 minutos. Se foi a companhia e não servir, você pode pedir outro voo ou todo o dinheiro de volta.",
        ajuda: "/app/passagens/b1?ajuda=1&voo=f-volta&caso=mudou&para=2027-01-21T23%3A30%3A00.000Z",
        titulo: "Seu voo mudou: CGH → SDU",
        texto: "Antes: qui 21/01 às 19:00. Depois: qui 21/01 às 20:30.",
        urgente: false,
        emails: ["e1"],
      },
    ]);
    // Não é "passagem nova".
    expect(novas).toEqual([]);
  });

  it("linha 7: voo cancelado → 'Voo cancelado pela companhia?'", () => {
    const { mudancas } = ler([email({ ...COM_CODIGO, status: "cancelled" }, [IDA, VOLTA])]);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0]).toMatchObject({
      titulo: "Voo cancelado pela companhia? SDU → CGH e CGH → SDU",
      texto: "Um e-mail fala do cancelamento de: seg 18/01 às 07:00; qui 21/01 às 19:00.",
      urgente: false,
    });
  });

  it("linha 7: cancelado só um trecho → fala só dele", () => {
    const { mudancas } = ler([email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA])]);
    expect(mudancas.map((m) => m.titulo)).toEqual(["Voo cancelado pela companhia? CGH → SDU"]);
  });

  it("linha 8: sai nas próximas 24 horas, pelo horário velho ou pelo novo → avisa de madrugada", () => {
    const urgente = (now: string) => ler([email(COM_CODIGO, [TARDE])], { now }).mudancas[0].urgente;
    expect(urgente("2027-01-21T04:00:00Z")).toBe(true);
    expect(urgente("2027-01-20T21:00:00Z")).toBe(false);
    expect(urgente("2027-01-20T22:30:00Z")).toBe(true); // 19:00 está a menos de 24h
    expect(
      ler([email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA])], { now: "2027-01-21T04:00:00Z" })
        .mudancas[0].urgente,
    ).toBe(true);
  });

  it("o mesmo e-mail reenviado não gera outro aviso; uma segunda mudança gera", () => {
    const chave = (...c: ReturnType<typeof email>[]) => ler(c).mudancas.map((m) => m.key);
    const um = email(COM_CODIGO, [TARDE]);
    expect(chave(um, email(COM_CODIGO, [TARDE], "e2"))).toEqual(chave(um));
    const outra = email(COM_CODIGO, [["CGH", "SDU", "2027-01-21T21:00"]], "e2");
    expect(chave(um, outra)).toEqual(["voo-mudou:f-volta:2027-01-21T21:00"]);
  });

  it("e-mail sem código: pergunta em vez de afirmar", () => {
    expect(ler([email({}, [IDA, TARDE])]).mudancas[0].titulo).toBe("Seu voo mudou? CGH → SDU");
  });

  it("lembrete com o mesmo horário não é mudança nem passagem nova", () => {
    expect(ler([email(COM_CODIGO, [VOLTA])])).toEqual({ mudancas: [], novas: [] });
  });

  it("passagem que o app ainda não tem continua como passagem nova", () => {
    const nova = email({ locator: "ZZZ999" }, [["SDU", "CGH", "2027-03-01T07:00"]]);
    expect(ler([nova])).toEqual({ mudancas: [], novas: ["e1"] });
  });

  it("voo que já saiu: não diz que o voo mudou", () => {
    expect(ler([email(COM_CODIGO, [TARDE])], { now: "2027-01-22T12:00:00Z" }).mudancas).toEqual([]);
  });

  it("confirmação velha, de antes de a pessoa corrigir a passagem, não é mudança", () => {
    const alteradaEm = new Map([["b1", "2027-01-10T14:00:00Z"]]);
    expect(ler([email(COM_CODIGO, [TARDE])], { alteradaEm }).mudancas).toEqual([]);
  });

  it("confirmação velha na fila não cala a mudança que chegou depois", () => {
    const alteradaEm = new Map([["b1", "2027-01-10T11:30:00Z"]]);
    const { mudancas, novas } = ler(
      [email(COM_CODIGO, [VOLTA], "e1"), email(COM_CODIGO, [TARDE], "e2")],
      { alteradaEm },
    );
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].texto).toContain("Depois: qui 21/01 às 20:30");
    expect(novas).toEqual([]);
  });

  it("marcar o check-in depois do e-mail (mexe na passagem) não apaga o aviso de mudança", () => {
    const alteradaEm = new Map([["b1", "2027-01-10T14:00:00Z"]]);
    const mudou = email(COM_CODIGO, [TARDE], "e1", "change");
    expect(ler([mudou], { alteradaEm }).mudancas).toHaveLength(1);
    const cancelou = email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA], "e1", "cancellation");
    expect(ler([cancelou], { alteradaEm }).mudancas).toHaveLength(1);
  });

  it("aviso de mudança mais velho que o e-mail já importado não volta atrás", () => {
    const alteradaEm = new Map([["b1", "2027-01-10T14:00:00Z"]]);
    const importados = [
      { bookingId: "b1", receivedAt: "2027-01-10T12:00:00Z", rotas: ["CGH → SDU"] },
    ];
    const velho = email(COM_CODIGO, [TARDE], "e1", "change"); // recebido às 11h
    expect(ler([velho], { alteradaEm, importados }).mudancas).toEqual([]);
    const novo = email(COM_CODIGO, [TARDE], "e3", "change"); // recebido às 13h
    expect(ler([novo], { alteradaEm, importados }).mudancas).toHaveLength(1);
  });

  it("importar a mudança da ida não cala a mudança da volta, que chegou antes", () => {
    const alteradaEm = new Map([["b1", "2027-01-10T14:00:00Z"]]);
    const importados = [
      { bookingId: "b1", receivedAt: "2027-01-10T12:00:00Z", rotas: ["SDU → CGH"] },
    ];
    const volta = email(COM_CODIGO, [TARDE], "e1", "change");
    expect(ler([volta], { alteradaEm, importados }).mudancas).toHaveLength(1);
    const cancela = email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA], "e1", "cancellation");
    expect(ler([cancela], { alteradaEm, importados }).mudancas).toHaveLength(1);
  });

  it("duas pessoas no mesmo voo: uma mudança, e nenhum cancelamento falso", () => {
    const duas = [VOOS[0], VOOS[1], { ...VOOS[1], id: "f-bia" }].map((f, i) => ({
      ...f,
      passenger: ["Ana", "Ana", "Bia"][i],
    }));
    const { mudancas } = ler([email(COM_CODIGO, [TARDE])], { flights: duas });
    expect(mudancas.map((m) => m.titulo)).toEqual([expect.stringContaining("Seu voo mudou")]);
    const cancelado = ler([email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA])], {
      flights: duas,
    });
    for (const m of cancelado.mudancas) expect(m.titulo.match(/CGH → SDU/g)).toHaveLength(1);
  });

  it("cancelamento que cita um trecho que a passagem não tem: não acusa os voos dela", () => {
    const outro = email({ ...COM_CODIGO, status: "cancelled" }, [
      ["GRU", "GIG", "2027-01-25T10:00"],
    ]);
    const { mudancas } = ler([outro]);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].titulo).toBe("Cancelamento a conferir");
    expect(mudancas[0].texto).toBe(
      "Um e-mail de cancelamento tem o código ABC123, mas cita outro trecho.",
    );
  });

  it("troca de aeroporto no mesmo dia: 'Seu voo mudou?', com as duas rotas", () => {
    const { mudancas, novas } = ler([email(COM_CODIGO, [["CGH", "GIG", "2027-01-21T20:00"]])]);
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0]).toMatchObject({
      titulo: "Seu voo mudou? CGH → GIG",
      texto: "Antes: qui 21/01 às 19:00, CGH → SDU. Depois: qui 21/01 às 20:00, CGH → GIG.",
    });
    expect(novas).toEqual([]);
  });

  it("passagem que a pessoa já cancelou não volta como mudança", () => {
    const bookings = [passagem({ status: "cancelled" })];
    expect(ler([email(COM_CODIGO, [TARDE])], { bookings }).mudancas).toEqual([]);
  });
});

// "Comprei, mas não vou usar", exemplo 21 da tabela aprovada pelo dono em 25/12/2026.
describe("a companhia mexe num voo que a pessoa não vai usar", () => {
  const parada = VOOS.map((f) =>
    f.id === "f-volta" ? { ...f, sem_uso: "nao_viajo" as const } : f,
  );
  it("mudou mais de 30 minutos: fala do dinheiro e de “Vou usar, sim”", () => {
    const { mudancas, novas } = ler([email(COM_CODIGO, [TARDE])], { flights: parada });
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0]).toMatchObject({
      titulo: "Mudou o voo que você não vai usar: CGH → SDU",
      texto: "Antes: qui 21/01 às 19:00. Depois: qui 21/01 às 20:30.",
      urgente: false,
    });
    expect(mudancas[0].direito).toMatch(/todo o dinheiro de volta.*“Vou usar, sim”/);
    expect(novas).toEqual([]);
  });
  it("avisa uma vez só, mesmo que a companhia mude de novo", () => {
    const chave = (hora: string) =>
      ler([email(COM_CODIGO, [["CGH", "SDU", `2027-01-21T${hora}`]])], { flights: parada })
        .mudancas[0].key;
    expect(chave("20:30")).toBe(chave("21:00"));
    const cancelou = email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA]);
    expect(ler([cancelou], { flights: parada }).mudancas[0].key).toBe(chave("20:30"));
  });
  it("já avisado antes de ela marcar: o recado novo sabe qual foi", () => {
    const mudou = email(COM_CODIGO, [TARDE]);
    const cancelou = email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA]);
    for (const e of [mudou, cancelou]) {
      const antes = ler([e]).mudancas[0].key;
      expect(ler([e], { flights: parada }).mudancas[0].jaDito).toContain(antes);
    }
  });
  it("mudança pequena não avisa, nem vira passagem nova", () => {
    const dez: Trecho = ["CGH", "SDU", "2027-01-21T19:10"];
    expect(ler([email(COM_CODIGO, [dez])], { flights: parada })).toEqual({
      mudancas: [expect.objectContaining({ calada: true })],
      novas: [],
    });
  });
  it("cancelado: pode dar o dinheiro de volta", () => {
    const { mudancas } = ler([email({ ...COM_CODIGO, status: "cancelled" }, [VOLTA])], {
      flights: parada,
    });
    expect(mudancas).toHaveLength(1);
    expect(mudancas[0].titulo).toBe("Cancelaram o voo que você não vai usar? CGH → SDU");
    expect(mudancas[0].direito).toMatch(/dinheiro de volta/);
  });
  it("cancelou a ida, que ele vai usar, junto: o aviso é o de sempre", () => {
    const { mudancas } = ler([email({ ...COM_CODIGO, status: "cancelled" }, [IDA, VOLTA])], {
      flights: parada,
    });
    expect(mudancas.map((m) => m.titulo)).toEqual([
      "Voo cancelado pela companhia? SDU → CGH e CGH → SDU",
    ]);
  });
});
