import { describe, expect, it } from "vitest";
import type { HolidayEvent } from "@/lib/holidays/types";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { proximasSemanas, rotinaDe, type MonitorDaRotina, type PrecoVisto } from "./semanas";

// Tabela 1 da segunda entrega (painel "Próximas semanas"). Cada "linha N" é uma linha dela:
// https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT
// Quem mora no Rio e olha o app na quarta, 06/01/2027, ao meio-dia.
const AGORA = "2027-01-06T15:00:00Z";
const RIO = "Rio de Janeiro";
const MONITORES: MonitorDaRotina[] = [
  { id: "ida", active: true, ...PONTE_AEREA.rioSp },
  { id: "volta", active: true, ...PONTE_AEREA.spRio },
];

let n = 0;
/** Trecho com a partida no horário de Brasília, numa passagem ativa. */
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
const passagem = (id: string, status: BookingRow["status"]) => ({ id, status }) as BookingRow;
const preco = (over: Partial<PrecoVisto> = {}): PrecoVisto => ({
  monitorId: "volta",
  date: "2027-01-14",
  time: "20:10",
  cents: 24000,
  vistoEm: AGORA,
  ...over,
});

function semanas(
  flights: FlightRow[],
  over: { precos?: PrecoVisto[]; holidays?: HolidayEvent[]; now?: string; quantas?: number } = {},
) {
  return proximasSemanas({
    rotina: rotinaDe(MONITORES, RIO)!,
    bookings: [passagem("ativa", "active"), passagem("cancelada", "cancelled")],
    flights,
    precos: [],
    holidays: [],
    now: AGORA,
    timeZone: "America/Sao_Paulo",
    quantas: 4,
    ...over,
  });
}
/** A semana de 10 a 16/01. */
const de10 = (...a: Parameters<typeof semanas>) =>
  semanas(...a).find((s) => s.inicio === "2027-01-10")!;

describe("a rotina sai dos monitores semanais e da cidade de casa", () => {
  it("a ida sai de casa e a volta chega em casa", () => {
    const r = rotinaDe(MONITORES, RIO)!;
    expect(r.ida?.dias).toEqual([1, 0]);
    expect(r.volta?.dias).toEqual([4, 5]);
  });

  it("para quem mora em São Paulo, os papéis se invertem e a semana começa na quinta", () => {
    const r = rotinaDe(MONITORES, "São Paulo")!;
    expect(r.ida?.origin).toBe("CGH");
    const lista = proximasSemanas({
      rotina: r,
      bookings: [passagem("ativa", "active")],
      flights: [voo("2027-01-07T19:00", "CGH>SDU"), voo("2027-01-11T07:00", "SDU>CGH")],
      precos: [],
      holidays: [],
      now: AGORA,
      timeZone: "America/Sao_Paulo",
      quantas: 1,
    });
    expect(lista).toMatchObject([
      { inicio: "2027-01-07", ida: { tipo: "comprada" }, volta: { tipo: "comprada" } },
    ]);
  });

  it("sem monitor semanal ligado, ou sem cidade de casa, não há rotina", () => {
    expect(rotinaDe([], RIO)).toBeNull();
    expect(rotinaDe(MONITORES, null)).toBeNull();
    expect(
      rotinaDe(
        MONITORES.map((m) => ({ ...m, active: false })),
        RIO,
      ),
    ).toBeNull();
    // Monitor de feriadão ou de datas não diz a rotina.
    const datas: MonitorDaRotina = { ...MONITORES[0], rule: { kind: "dates", ranges: [] } };
    expect(rotinaDe([datas], RIO)).toBeNull();
    // Nenhum monitor passa pela cidade de casa.
    expect(rotinaDe(MONITORES, "Curitiba")).toBeNull();
  });

  it("dois monitores do mesmo trecho somam os dias; o de outra cidade fica de fora", () => {
    const extra: MonitorDaRotina = {
      id: "ter",
      active: true,
      origin: "GIG",
      destination: "GRU",
      rule: { kind: "weekly", slots: [{ weekday: 2, from: "00:00", to: "08:00" }] },
    };
    const salvador: MonitorDaRotina = { ...extra, id: "ssa", destination: "SSA" };
    const r = rotinaDe([...MONITORES, extra, salvador], RIO)!;
    expect(r.ida?.dias.toSorted()).toEqual([0, 1, 2]);
    expect(r.ida?.monitores.map((m) => m.id)).toEqual(["ida", "ter"]);
  });
});

describe("tabela 1: painel Próximas semanas", () => {
  it("mostra 4 semanas, de domingo a sábado, a começar pela atual", () => {
    expect(semanas([]).map((s) => [s.inicio, s.fim])).toEqual([
      ["2027-01-03", "2027-01-09"],
      ["2027-01-10", "2027-01-16"],
      ["2027-01-17", "2027-01-23"],
      ["2027-01-24", "2027-01-30"],
    ]);
  });

  it("linha 1: ida comprada", () => {
    const f = voo("2027-01-11T07:00", "SDU>CGH");
    expect(de10([f]).ida).toEqual({ tipo: "comprada", voo: f, passou: false });
  });

  it("linha 2: volta faltando, com o menor preço entre os dias do trecho", () => {
    const precos = [
      preco({ date: "2027-01-15", time: "09:00", cents: 31000 }),
      preco(),
      preco({ date: "2027-01-21", cents: 10000 }),
    ];
    expect(de10([], { precos }).volta).toMatchObject({
      tipo: "falta",
      datas: ["2027-01-14", "2027-01-15"],
      preco: precos[1],
      monitorId: "volta",
    });
  });

  it("linha 4: sem preço nos últimos 3 dias, falta sem preço", () => {
    const velho = preco({ vistoEm: "2027-01-03T14:00:00Z" });
    expect(de10([], { precos: [velho] }).volta).toMatchObject({ tipo: "falta", preco: null });
    const recente = preco({ vistoEm: "2027-01-03T16:00:00Z" });
    expect(de10([], { precos: [recente] }).volta).toMatchObject({ preco: recente });
  });

  it("o preço que o Google viu fica 14 dias à vista, marcado como antigo (dono, 28/12/2026)", () => {
    const doGoogle = (vistoEm: string, over: Partial<PrecoVisto> = {}) =>
      preco({ vistoEm, confirmado: true, ...over });
    const volta = (...precos: PrecoVisto[]) => de10([], { precos }).volta;
    const de8Dias = doGoogle("2026-12-29T15:00:00Z");
    expect(volta(de8Dias)).toMatchObject({ preco: { ...de8Dias, antigo: true } });
    expect(volta(doGoogle("2026-12-23T16:00:00Z"))).toMatchObject({ preco: { antigo: true } });
    expect(volta(doGoogle("2026-12-23T14:00:00Z"))).toMatchObject({ preco: null });
    // O da fonte grátis continua valendo 3 dias; o recente não é marcado.
    expect(volta({ ...de8Dias, confirmado: false })).toMatchObject({ preco: null });
    const deOntem = doGoogle("2027-01-05T15:00:00Z", { date: "2027-01-15", time: "09:00" });
    expect(volta(deOntem)).toMatchObject({ preco: deOntem });
    expect(volta(deOntem)).not.toHaveProperty("preco.antigo");
    // Quase o mesmo preço: vale o recente. Bem mais barato: aparece o antigo.
    expect(volta(de8Dias, { ...deOntem, cents: 26000 })).toMatchObject({
      preco: { date: "2027-01-15" },
    });
    expect(volta(de8Dias, { ...deOntem, cents: 40000 })).toMatchObject({
      preco: { date: "2027-01-14", antigo: true },
    });
  });

  it("linha 5: ida na terça, fora do horário de sempre, conta como comprada", () => {
    expect(de10([voo("2027-01-12T10:00", "SDU>CGH")]).ida?.tipo).toBe("comprada");
  });

  it("a ida de sábado vale para a semana que começa no dia seguinte", () => {
    const lista = semanas([voo("2027-01-09T10:00", "SDU>CGH")]);
    expect(lista[1].ida?.tipo).toBe("comprada");
    expect(lista[0].outras).toEqual([]);
  });

  it("linha 6: GIG → GRU conta como comprada", () => {
    expect(de10([voo("2027-01-11T07:00", "GIG>GRU")]).ida?.tipo).toBe("comprada");
  });

  it("linha 7: ida de ônibus conta como comprada", () => {
    const f = voo("2027-01-10T23:00", "SDU>CGH", { airline: "BUS" });
    expect(de10([f]).ida).toMatchObject({ tipo: "comprada", voo: { airline: "BUS" } });
  });

  it("linha 8: 'Volto por outro meio' na ida, ou 'Cheguei por outro meio' depois da volta", () => {
    const ida = voo("2027-01-11T07:00", "SDU>CGH", { ignore_missing_return: true });
    expect(de10([ida]).volta).toEqual({ tipo: "outro-meio" });
    // Voltou de outro jeito e depois marcou, na ida seguinte, que chegou por outro meio.
    const seguinte = voo("2027-01-18T07:00", "SDU>CGH", { ignore_missing_leg: true });
    expect(de10([voo("2027-01-11T07:00", "SDU>CGH"), seguinte]).volta).toEqual({
      tipo: "outro-meio",
    });
    // Só a volta comprada, com "Cheguei por outro meio": a ida está resolvida.
    const volta = voo("2027-01-14T20:00", "CGH>SDU", { ignore_missing_leg: true });
    expect(de10([volta]).ida).toEqual({ tipo: "outro-meio" });
  });

  it("linha 9: passagem cancelada volta a faltar", () => {
    const f = voo("2027-01-11T07:00", "SDU>CGH", { booking_id: "cancelada" });
    expect(de10([f]).ida?.tipo).toBe("falta");
  });

  it("linha 10: a ida passou e a volta não: a semana fica; passaram as duas: ela sai", () => {
    const [atual] = semanas([voo("2027-01-04T07:00", "SDU>CGH")]);
    expect(atual.inicio).toBe("2027-01-03");
    expect(atual.ida).toMatchObject({ tipo: "comprada", passou: true });
    expect(atual.volta).toMatchObject({ tipo: "falta" });
    // Sexta às 14h: a janela da volta (até 13h) acabou.
    expect(semanas([], { now: "2027-01-08T17:00:00Z" })[0].inicio).toBe("2027-01-10");
    // Com um voo de volta no sábado, a semana ainda não acabou.
    const sabado = voo("2027-01-09T10:00", "CGH>SDU");
    expect(semanas([sabado], { now: "2027-01-08T17:00:00Z" })[0].inicio).toBe("2027-01-03");
  });

  it("ida que não foi comprada e cujo dia passou não aparece como falta", () => {
    expect(semanas([])[0].ida).toEqual({ tipo: "passou" });
  });

  it("no meio do trecho, só os dias que restam: quinta à noite já foi, sexta ainda dá", () => {
    const [atual] = semanas([], { now: "2027-01-08T11:00:00Z" });
    expect(atual.volta).toMatchObject({ tipo: "falta", datas: ["2027-01-08"] });
  });

  it("linha 11: outra viagem na mesma semana ganha linha própria; a que passou, não", () => {
    const salvador = voo("2027-01-13T12:00", "CGH>SSA");
    const passada = voo("2027-01-05T12:00", "CGH>SSA");
    const lista = semanas([salvador, passada]);
    expect(lista[1].outras).toEqual([salvador]);
    expect(lista[0].outras).toEqual([]);
  });

  it("duas idas na mesma semana: a primeira é a ida, a outra aparece embaixo", () => {
    const a = voo("2027-01-11T07:00", "SDU>CGH");
    const b = voo("2027-01-13T07:00", "SDU>CGH");
    const s = de10([b, a]);
    expect(s.ida).toMatchObject({ voo: a });
    expect(s.outras).toEqual([b]);
  });

  it("conexão em Guarulhos a caminho de Salvador não é a ida: aparece como outra viagem", () => {
    const a = voo("2027-01-10T08:00", "GIG>GRU");
    const b = voo("2027-01-10T11:00", "GRU>SSA");
    const s = de10([a, b]);
    expect(s.ida).toMatchObject({ tipo: "falta" });
    expect(s.outras).toEqual([a, b]);
  });

  it("bate-volta na segunda: ida e volta ficam na mesma semana", () => {
    const a = voo("2027-01-11T07:00", "SDU>CGH");
    const b = voo("2027-01-11T20:00", "CGH>SDU");
    expect(de10([a, b])).toMatchObject({ ida: { voo: a }, volta: { voo: b } });
  });

  it("duas pessoas no mesmo voo, na mesma passagem, são uma viagem só", () => {
    const a = voo("2027-01-11T07:00", "SDU>CGH", { passenger: "A" });
    const s = de10([a, { ...a, id: "outro", passenger: "B" }]);
    expect(s.outras).toEqual([]);
  });

  it("linha 12: feriado da semana vira nota, sem repetir o nome", () => {
    const feriado = (date: string, name: string, kind = "holiday") =>
      ({ date, endDate: date, name, kind }) as unknown as HolidayEvent;
    const holidays = [
      feriado("2027-01-20", "São Sebastião"),
      feriado("2027-01-20", "São Sebastião"),
      feriado("2027-01-21", "Data comemorativa", "observance"),
    ];
    expect(semanas([], { holidays }).map((s) => s.feriados)).toEqual([
      [],
      [],
      ["São Sebastião"],
      [],
    ]);
  });

  it("só com o monitor da ida, a volta não aparece", () => {
    const lista = proximasSemanas({
      rotina: rotinaDe([MONITORES[0]], RIO)!,
      bookings: [],
      flights: [],
      precos: [],
      holidays: [],
      now: AGORA,
      timeZone: "America/Sao_Paulo",
      quantas: 1,
    });
    expect(lista).toMatchObject([{ inicio: "2027-01-10", volta: null, ida: { tipo: "falta" } }]);
  });
});
