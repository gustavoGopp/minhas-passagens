import { describe, expect, it } from "vitest";
import { getHolidays, type HolidayEvent } from "@/lib/holidays";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { diaDoResumo, resumoDeDomingo } from "./resumo";
import type { SemViagem } from "./sem-viagem";
import type { Achado } from "./tudo-certo";
import { rotinaDe, type PrecoVisto } from "./semanas";
import { datasOu, googleQuando, precoEmPalavras } from "./textos";

// Tabela 3 da segunda entrega (resumo de domingo). Cada "linha N" é uma linha dela:
// https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT
// Em 25/12/2026 o dono trocou a lista "Falta comprar" pelas compras da semana (exemplo 13 de
// https://claude.ai/artifact/SAzhE7us6ZTnzuAVHD7AuA).
const SP = "America/Sao_Paulo";
// Domingo, 10/01/2027, 9h em Brasília.
const DOMINGO_9H = "2027-01-10T12:00:00Z";
const DO_MONITOR = {
  active: true,
  target_cents: 25000,
  margin_cents: null,
  margin_pct: null,
  frequency: "daily" as const,
  last_checked_at: DOMINGO_9H,
  last_error: null,
};
const MONITORES = [
  { id: "ida", ...DO_MONITOR, ...PONTE_AEREA.rioSp },
  { id: "volta", ...DO_MONITOR, ...PONTE_AEREA.spRio },
];
const ROTINA = rotinaDe(MONITORES, "Rio de Janeiro");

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
  over: {
    rotina?: typeof ROTINA;
    now?: string;
    placar?: string[];
    marcas?: SemViagem[];
    pendencias?: string[];
    holidays?: HolidayEvent[];
    achados?: Achado[] | null;
  } = {},
) =>
  resumoDeDomingo({
    rotina: ROTINA,
    monitores: MONITORES,
    bookings: [{ id: "ativa", status: "active" } as BookingRow],
    flights,
    precos,
    holidays: [],
    achados: [],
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
        "Compras da semana",
        "Volta: R$\u00a0240, qui 21/01 às 20:10.",
      ].join("\n"),
    );
    expect(e).toMatchObject({ key: "resumo:2027-01-10", path: "/app/viagens", urgent: false });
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

  // Exemplos 10, 12 e 13 dos 16 aprovados em 26/12/2026: o que ainda pode esperar vem aqui.
  it("o que esperou a semana: antes das compras e, sozinho, também gera o resumo", () => {
    const pendencias = ["Crédito vence em 30 dias. Gol · validade 09/02."];
    const e = resumo([voo("2027-01-11T07:00", "SDU>CGH"), ...SEGUINTES], [preco()], {
      pendencias,
    })!;
    expect(e.body).toMatch(
      /Check-in aberto\.\n\nPara resolver\nCrédito vence em 30 dias\. .*\n\nCompras da semana\n/,
    );
    expect(e.botoes?.map((b) => b.rotulo)).toEqual(["Ver as compras", "Resolver"]);
    const so = resumo([], [], { rotina: null, pendencias })!;
    expect(so.body).toBe(`Para resolver\n${pendencias[0]}`);
    expect(so.path).toBe("/app");
  });

  it("exemplo 13 de 27/12: o ônibus do feriado entra em Para resolver, sem gerar resumo a mais", () => {
    // Carnaval de 2027: a volta de 04 ou 05/02 custa mais que o dobro do teto.
    const holidays = getHolidays(2027, { uf: "RJ" });
    const caro = preco({ date: "2027-02-05", cents: 142200 });
    const semVolta = SEGUINTES.filter((f) => !f.departs_at.startsWith("2027-02-0"));
    const ida = voo("2027-02-01T07:00", "SDU>CGH");
    const r = resumo([...semVolta, ida], [caro], { holidays });
    expect(r?.body).toContain("Para resolver\nVolta de 05/02: garanta o ônibus.");
    expect(r?.botoes).toEqual([{ rotulo: "Ver as compras", href: "/app/viagens" }]);
  });

  it("a passagem que espera em Importar não ganha a linha do ônibus; sem saber, também não", () => {
    const holidays = getHolidays(2027, { uf: "RJ" });
    const semVolta = SEGUINTES.filter((f) => !f.departs_at.startsWith("2027-02-0"));
    const voos = [...semVolta, voo("2027-02-01T07:00", "SDU>CGH")];
    const caro = preco({ date: "2027-02-05", cents: 142200 });
    for (const achados of [[{ de: "CGH", para: "SDU", dia: "2027-02-05" }], null])
      expect(resumo(voos, [caro], { holidays, achados })?.body).not.toContain("ônibus");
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
    const falta = e.body.split("Compras da semana\n")[1].split("\n");
    expect(falta).toHaveLength(9);
    expect(falta[0]).toBe("Volta: R$\u00a0240, qui 21/01 às 20:10, visto ontem.");
    expect(falta[1]).toBe("Ainda faltam");
    expect(falta[2]).toBe("Ida de 10 ou 11/01: sem preço ainda.");
    expect(falta[7]).toBe("Ida de 31/01 ou 01/02: sem preço ainda.");
    expect(e.body).not.toContain("Esta semana");
  });

  it("sem viagem e sem trecho perto faltando, a passagem barata de mais à frente ainda gera o resumo", () => {
    const quatro = [11, 18, 25, 32].flatMap((d) =>
      ["SDU>CGH", "CGH>SDU"].map((rota, i) => {
        const dia = new Date(Date.UTC(2027, 0, d + 7 + 3 * i)).toISOString().slice(0, 10);
        return voo(`${dia}T19:05`, rota);
      }),
    );
    const estaSemana = [
      { id: "a", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-10" },
      { id: "b", de: "São Paulo", para: "Rio de Janeiro", dia: "2027-01-14" },
    ];
    const de = (cents: number) =>
      resumo(quatro, [preco({ date: "2027-03-18", cents })], { marcas: estaSemana });
    expect(de(24000)?.body).toBe("Compras da semana\nVolta: R$\u00a0240, qui 18/03 às 20:10.");
    expect(de(29000)).toBeNull();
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

  it("sem o voo, o preço sai com o dia e sem a hora", () => {
    const vistoEm = "2027-01-10T10:00:00Z";
    expect(precoEmPalavras(preco({ time: null, vistoEm }), DOMINGO_9H, SP)).toBe(
      "R$\u00a0240, qui 21/01, falta ver o voo",
    );
  });

  it("nas telas, o preço diz que é do Google e de quando", () => {
    const de = (vistoEm: string) => googleQuando(vistoEm, DOMINGO_9H, SP);
    expect(de("2027-01-10T10:12:00Z")).toBe("Google, hoje às 7h12");
    expect(de("2027-01-10T10:00:00Z")).toBe("Google, hoje às 7h");
    expect(de("2027-01-10T01:00:00Z")).toBe("Google, ontem");
    expect(de("2027-01-08T12:00:00Z")).toBe("Google, há 2 dias");
  });
});
