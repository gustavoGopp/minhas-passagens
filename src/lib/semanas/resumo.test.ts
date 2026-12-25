import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { diaDoResumo, resumoDeDomingo } from "./resumo";
import { rotinaDe, type PrecoVisto } from "./semanas";
import { datasOu, precoEmPalavras } from "./textos";

// Tabela 3 da segunda entrega (resumo de domingo). Cada "linha N" é uma linha dela:
// https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT
const SP = "America/Sao_Paulo";
// Domingo, 10/01/2027, 9h em Brasília.
const DOMINGO_9H = "2027-01-10T12:00:00Z";
const ROTINA = rotinaDe(
  [
    { id: "ida", active: true, ...PONTE_AEREA.rioSp },
    { id: "volta", active: true, ...PONTE_AEREA.spRio },
  ],
  "Rio de Janeiro",
);

let n = 0;
function voo(local: string, rota: string, over: Partial<FlightRow> = {}): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id: `f${++n}`,
    booking_id: "ativa",
    airline: "G3",
    flight_number: null,
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ...over,
  };
}
const preco = (over: Partial<PrecoVisto> = {}): PrecoVisto => ({
  monitorId: "volta",
  date: "2027-01-21",
  time: "20:10",
  cents: 24000,
  vistoEm: DOMINGO_9H,
  ...over,
});
/** Ida e volta de todas as semanas seguintes (17/01 a 06/02), menos a volta de 21 ou 22/01. */
const SEGUINTES = [
  voo("2027-01-18T07:00", "SDU>CGH"),
  voo("2027-01-25T07:00", "SDU>CGH"),
  voo("2027-01-29T11:30", "CGH>SDU"),
  voo("2027-02-01T07:00", "SDU>CGH"),
  voo("2027-02-05T11:30", "CGH>SDU"),
];
const resumo = (
  flights: FlightRow[],
  precos: PrecoVisto[] = [],
  over: { rotina?: typeof ROTINA; now?: string; placar?: string[] } = {},
) =>
  resumoDeDomingo({
    rotina: ROTINA,
    bookings: [{ id: "ativa", status: "active" } as BookingRow],
    flights,
    precos,
    holidays: [],
    now: DOMINGO_9H,
    timeZone: SP,
    ...over,
  });

describe("quando sai", () => {
  it("linhas 1 a 3: domingo das 9h até o fim do dia; nos outros dias, não", () => {
    expect(diaDoResumo("2027-01-10T11:59:00Z", SP)).toBeNull();
    expect(diaDoResumo(DOMINGO_9H, SP)).toBe("2027-01-10");
    expect(diaDoResumo("2027-01-10T14:00:00Z", SP)).toBe("2027-01-10");
    // Meia-noite de domingo para segunda.
    expect(diaDoResumo("2027-01-11T03:00:00Z", SP)).toBeNull();
    expect(diaDoResumo("2027-01-09T15:00:00Z", SP)).toBeNull();
  });
});

describe("o que diz", () => {
  it("o texto de exemplo da tabela, palavra por palavra", () => {
    const daSemana = [
      voo("2027-01-11T07:00", "SDU>CGH"),
      voo("2027-01-15T11:30", "CGH>SDU", { airline: "AD" }),
    ];
    const e = resumo([...daSemana, ...SEGUINTES], [preco()])!;
    expect(e.title).toBe("Sua semana: 2 viagens, falta 1 trecho");
    expect(e.body).toBe(
      [
        "Esta semana (10/01 a 16/01)",
        "Ida: seg 11/01 às 07:00, SDU → CGH, Gol. Check-in aberto.",
        "Volta: sex 15/01 às 11:30, CGH → SDU, Azul. Check-in abre ter 12/01 às 11:30.",
        "",
        "Falta comprar",
        "Volta de 21 ou 22/01: R$\u00a0240, qui 21/01 às 20:10.",
      ].join("\n"),
    );
    expect(e).toMatchObject({ key: "resumo:2027-01-10", path: "/app/semanas", urgent: false });
  });

  it("linha 4: nenhum voo e nada faltando: não sai nada", () => {
    expect(resumo([], [], { rotina: null })).toBeNull();
  });

  it("placar da compra de mentira: vai no fim do resumo, e sozinho não gera aviso", () => {
    const placar = ["Compra de mentira (semana 1 de 4)", "O app compraria 1 trecho, por R$ 240."];
    const e = resumo([voo("2027-01-13T12:00", "GIG>SSA")], [], { rotina: null, placar })!;
    expect(e.title).toBe("Sua semana: 1 viagem");
    expect(e.body.endsWith(`\n\n${placar.join("\n")}`)).toBe(true);
    expect(resumo([], [], { rotina: null, placar })).toBeNull();
  });

  it("sem rotina, o resumo traz só as viagens", () => {
    const e = resumo([voo("2027-01-13T12:00", "GIG>SSA")], [], { rotina: null })!;
    expect(e.title).toBe("Sua semana: 1 viagem");
    expect(e.body).toBe(
      "Esta semana (10/01 a 16/01)\nViagem: qua 13/01 às 12:00, GIG → SSA, Gol. Check-in abre seg 11/01 às 12:00.",
    );
  });

  it("linha 7: ônibus não fala de check-in; check-in feito é dito", () => {
    const e = resumo([
      voo("2027-01-10T23:00", "SDU>CGH", { airline: "BUS" }),
      voo("2027-01-15T11:30", "CGH>SDU", { checkin_done: true }),
    ])!;
    expect(e.body).toContain("Ida: dom 10/01 às 23:00, SDU → CGH, Ônibus.\n");
    expect(e.body).toContain("Volta: sex 15/01 às 11:30, CGH → SDU, Gol. Check-in feito.");
  });

  it("linha 8: uma linha por trecho das próximas 4 semanas, com ou sem preço", () => {
    const e = resumo([], [preco({ vistoEm: "2027-01-09T12:00:00Z" })])!;
    expect(e.title).toBe("Sua semana: nenhuma viagem, faltam 8 trechos");
    const falta = e.body.split("Falta comprar\n")[1].split("\n");
    expect(falta).toHaveLength(8);
    expect(falta[0]).toBe("Ida de 10 ou 11/01: sem preço ainda.");
    expect(falta[3]).toBe("Volta de 21 ou 22/01: R$\u00a0240, qui 21/01 às 20:10, visto ontem.");
    expect(falta[6]).toBe("Ida de 31/01 ou 01/02: sem preço ainda.");
    expect(e.body).not.toContain("Esta semana");
  });

  it("a volta marcada para hoje não tira uma das 4 semanas seguintes", () => {
    const { body } = resumo([voo("2027-01-10T20:00", "CGH>SDU")])!;
    expect(body).toContain("Volta: dom 10/01 às 20:00");
    expect(body).toContain("Ida de 31/01 ou 01/02");
    expect(body).not.toContain("Ida de 07 ou 08/02");
  });

  it("voo que já saiu, de outra semana ou cancelado não entra", () => {
    const e = resumo(
      [
        voo("2027-01-10T07:00", "GIG>SSA"),
        voo("2027-01-17T12:00", "SSA>GIG"),
        voo("2027-01-13T12:00", "GIG>SSA", { booking_id: "cancelada" }),
      ],
      [],
      { rotina: null },
    );
    expect(e).toBeNull();
  });
});

describe("palavras", () => {
  it("datas do trecho", () => {
    expect(datasOu(["2027-01-22"])).toBe("22/01");
    expect(datasOu(["2027-01-20", "2027-01-21", "2027-01-22"])).toBe("20, 21 ou 22/01");
    expect(datasOu(["2027-01-31", "2027-02-01"])).toBe("31/01 ou 01/02");
  });

  it("preço de hoje não diz quando foi visto; o mais antigo diz", () => {
    const de = (vistoEm: string) => precoEmPalavras(preco({ vistoEm }), DOMINGO_9H, SP);
    expect(de("2027-01-10T10:00:00Z")).toBe("R$\u00a0240, qui 21/01 às 20:10");
    // 01:00 UTC de domingo ainda é sábado em Brasília.
    expect(de("2027-01-10T01:00:00Z")).toBe("R$\u00a0240, qui 21/01 às 20:10, visto ontem");
    expect(de("2027-01-08T12:00:00Z")).toBe("R$\u00a0240, qui 21/01 às 20:10, visto há 2 dias");
  });
});
