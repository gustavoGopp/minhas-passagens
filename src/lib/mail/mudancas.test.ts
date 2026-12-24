// Linhas 6 a 8 da tabela da quarta entrega (parte 2), aprovada pelo dono em 23/12/2026 no
// chat do projeto. O app avisa e mostra; o horário só muda quando a pessoa confirma.
import { describe, expect, it } from "vitest";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";
import { mudancasDeVoo, novasParaAvisar } from "./mudancas";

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

function email(campos: Partial<BookingDraft>, trechos: Trecho[], id = "e1"): Candidate {
  return {
    id,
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
  candidates: Candidate[],
  over: { now?: string; bookings?: BookingRow[]; alteradaEm?: Map<string, string> } = {},
) {
  const bookings = over.bookings ?? [passagem()];
  const decisions = decideCandidates({
    candidates,
    bookings,
    flights: VOOS,
    alteradaEm: over.alteradaEm,
  });
  const mudancas = mudancasDeVoo({ decisions, bookings, flights: VOOS, now: over.now ?? AGORA });
  return { mudancas, novas: novasParaAvisar(decisions, mudancas) };
}
const COM_CODIGO = { locator: "ABC123" };

describe("a companhia muda o voo por e-mail", () => {
  it("linha 6: o voo de 21/01 passa de 19h para 20h30 → 'Seu voo mudou', com antes e depois", () => {
    const { mudancas, novas } = ler([email(COM_CODIGO, [TARDE])]);
    expect(mudancas).toEqual([
      {
        key: "voo-mudou:f-volta:2027-01-21T20:30",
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
    const chave = (...c: Candidate[]) => ler(c).mudancas.map((m) => m.key);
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

  it("voo que já saiu, ou e-mail mais antigo que a última mudança: não diz que o voo mudou", () => {
    expect(ler([email(COM_CODIGO, [TARDE])], { now: "2027-01-22T12:00:00Z" }).mudancas).toEqual([]);
    const alteradaEm = new Map([["b1", "2027-01-10T14:00:00Z"]]);
    expect(ler([email(COM_CODIGO, [TARDE])], { alteradaEm })).toEqual({
      mudancas: [],
      novas: ["e1"],
    });
  });

  it("passagem que a pessoa já cancelou não volta como mudança", () => {
    const bookings = [passagem({ status: "cancelled" })];
    expect(ler([email(COM_CODIGO, [TARDE])], { bookings }).mudancas).toEqual([]);
  });
});
