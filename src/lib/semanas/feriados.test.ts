import { describe, expect, it } from "vitest";
import { getHolidays, type HolidayOverride, type HolidayPreferences } from "@/lib/holidays";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { resumoDeDomingo } from "./resumo";
import { proximasSemanas, rotinaDe, type MonitorDaRotina } from "./semanas";

// Tabela da sexta entrega, aprovada pelo dono em 24/12/2026 no cartão da thread "Considerar
// feriados do Rio e São Paulo". Cada "linha N" é um item dela. Trabalha em São Paulo.
const MONITORES: MonitorDaRotina[] = [
  { id: "para-sp", active: true, ...PONTE_AEREA.rioSp },
  { id: "para-rio", active: true, ...PONTE_AEREA.spRio },
];
const PERFIL_RIO: HolidayPreferences = { uf: "RJ", city: "RJ-RJ" };
const PERFIL_SP: HolidayPreferences = { uf: "SP", city: "SP-SP" };

let n = 0;
function voo(local: string, rota: string): FlightRow {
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
  };
}
interface Caso {
  casa?: string;
  perfil?: HolidayPreferences;
  ajustes?: HolidayOverride[];
  flights?: FlightRow[];
}
const entrada = (hoje: string, c: Caso) => ({
  rotina: rotinaDe(MONITORES, c.casa ?? "Rio de Janeiro")!,
  bookings: [{ id: "ativa", status: "active" } as BookingRow],
  flights: c.flights ?? [],
  precos: [],
  holidays: getHolidays(
    2027,
    { ...(c.perfil ?? PERFIL_RIO), tambem: lugaresDaRotina(MONITORES) },
    c.ajustes,
  ),
  now: new Date(`${hoje}:00-03:00`).toISOString(),
  timeZone: "America/Sao_Paulo",
});
const semanas = (hoje: string, c: Caso = {}) =>
  proximasSemanas({ ...entrada(hoje, c), quantas: 4 });
const semana = (inicio: string, hoje: string, c: Caso = {}) =>
  semanas(hoje, c).find((s) => s.inicio === inicio)!;

describe("feriado na cidade do trabalho muda os dias do trecho", () => {
  it("linha 1: seg 25/01, aniversário de São Paulo: a ida pode ser até terça", () => {
    const s = semana("2027-01-24", "2027-01-20T12:00");
    expect(s.feriados).toEqual(["Aniversário da Cidade (São Paulo)"]);
    expect(s.ida).toMatchObject({
      tipo: "falta",
      datas: ["2027-01-24", "2027-01-25", "2027-01-26"],
    });
    expect(s.volta).toMatchObject({ tipo: "falta", datas: ["2027-01-28", "2027-01-29"] });
  });

  it("linha 1: a ida só vira 'já passou' na terça depois das 8h, o limite de sempre", () => {
    const ida = (hoje: string) => semana("2027-01-24", hoje).ida;
    expect(ida("2027-01-25T20:00")).toMatchObject({ datas: ["2027-01-25", "2027-01-26"] });
    expect(ida("2027-01-26T07:00")).toMatchObject({ datas: ["2027-01-26"] });
    expect(ida("2027-01-26T09:00")).toEqual({ tipo: "passou" });
  });

  it("linha 4: qui 27/05, Corpus Christi: a volta pode ser na quarta", () => {
    const s = semana("2027-05-23", "2027-05-19T12:00");
    expect(s.ida).toMatchObject({ datas: ["2027-05-23", "2027-05-24"] });
    expect(s.volta).toMatchObject({ datas: ["2027-05-26", "2027-05-27", "2027-05-28"] });
  });

  it("feriado na sexta não muda nada: já dá para voltar na quinta (09/07, São Paulo)", () => {
    const s = semana("2027-07-04", "2027-06-30T12:00");
    expect(s.feriados).toEqual(["Revolução Constitucionalista (São Paulo)"]);
    expect(s.volta).toMatchObject({ datas: ["2027-07-08", "2027-07-09"] });
  });

  it("linha 6: ter 07/09: nada muda, o app não supõe a emenda", () => {
    const s = semana("2027-09-05", "2027-09-01T12:00");
    expect(s.feriados).toEqual(["Independência do Brasil"]);
    expect(s.ida).toMatchObject({ datas: ["2027-09-05", "2027-09-06"] });
    expect(s.volta).toMatchObject({ datas: ["2027-09-09", "2027-09-10"] });
  });
});

describe("semana com 2 dias úteis ou menos não é cobrada", () => {
  it("linha 2: Carnaval: ida e volta aparecem como semana de feriado", () => {
    const s = semana("2027-02-07", "2027-02-03T12:00");
    expect(s.ida).toEqual({ tipo: "feriado" });
    expect(s.volta).toEqual({ tipo: "feriado" });
    expect(semana("2027-02-14", "2027-02-03T12:00").ida?.tipo).toBe("falta");
  });

  it("linha 3: com um trecho do Carnaval comprado, o outro continua sendo cobrado", () => {
    const ida = voo("2027-02-07T18:00", "SDU>CGH");
    const s = semana("2027-02-07", "2027-02-03T12:00", { flights: [ida] });
    expect(s.ida).toMatchObject({ tipo: "comprada" });
    expect(s.volta?.tipo).toBe("falta");
    const volta = voo("2027-02-11T19:00", "CGH>SDU");
    const t = semana("2027-02-07", "2027-02-03T12:00", { flights: [volta] });
    expect(t.volta).toMatchObject({ tipo: "comprada" });
    expect(t.ida?.tipo).toBe("falta");
  });

  it("o resumo de domingo não cobra o Carnaval", () => {
    const e = resumoDeDomingo({ achados: [], ...entrada("2027-02-07T09:00", {}), monitores: [] })!;
    expect(e.title).toBe("Sua semana: nenhuma viagem, faltam 6 trechos");
    expect(e.body).not.toContain("07 ou 08/02");
    expect(e.body).not.toContain("11 ou 12/02");
    expect(e.body).toContain("Ida de 14 ou 15/02");
  });

  it("a semana de feriado sai da lista quando passa", () => {
    expect(semanas("2027-02-12T12:00")[0].inicio).toBe("2027-02-07");
    expect(semanas("2027-02-13T12:00")[0].inicio).toBe("2027-02-14");
  });
});

describe("feriado só da cidade de casa aparece, mas não muda a viagem", () => {
  it.each([
    ["2027-01-17", "2027-01-13T12:00", "Dia de São Sebastião (Rio de Janeiro)"],
    ["2027-04-18", "2027-04-14T12:00", "Dia de São Jorge (Rio de Janeiro)"],
  ])("linha 5: semana de %s", (inicio, hoje, nome) => {
    for (const perfil of [PERFIL_RIO, PERFIL_SP]) {
      const s = semana(inicio, hoje, { perfil });
      expect(s.feriados).toContain(nome);
      expect(s.ida).toMatchObject({ tipo: "falta" });
      expect(s.ida).toHaveProperty("datas.length", 2);
      expect(s.volta).toHaveProperty("datas.length", 2);
    }
  });
});

describe("perfil com São Paulo como cidade de casa: a mesma regra, com os nomes trocados", () => {
  const SP: Caso = { casa: "São Paulo", perfil: PERFIL_SP };

  it("a volta para São Paulo ganha a terça depois do feriado de 25/01", () => {
    const s = semana("2027-01-21", "2027-01-20T12:00", SP);
    expect(s.ida).toMatchObject({ datas: ["2027-01-21", "2027-01-22"] });
    expect(s.volta).toMatchObject({ datas: ["2027-01-24", "2027-01-25", "2027-01-26"] });
  });

  it("no Carnaval, sobra a ida de antes e a volta de depois", () => {
    const [antes, depois] = ["2027-02-04", "2027-02-11"].map((d) =>
      semana(d, "2027-02-03T12:00", SP),
    );
    expect([antes.ida?.tipo, antes.volta?.tipo]).toEqual(["falta", "feriado"]);
    expect([depois.ida?.tipo, depois.volta?.tipo]).toEqual(["feriado", "falta"]);
  });

  it("com a ida de quinta 11/02 comprada, a volta de 07 ou 08/02 é cobrada", () => {
    const flights = [voo("2027-02-11T19:00", "CGH>SDU")];
    expect(semana("2027-02-04", "2027-02-03T12:00", { ...SP, flights }).volta?.tipo).toBe("falta");
  });
});

describe("o dono decide o que é feriado", () => {
  it("feriado escondido no Calendário não conta", () => {
    const ajustes: HolidayOverride[] = [
      { action: "hide", date: "2027-01-25", key: "city:BR-SP-SP:aniversario-da-cidade" },
    ];
    const s = semana("2027-01-24", "2027-01-20T12:00", { ajustes });
    expect(s.feriados).toEqual([]);
    expect(s.ida).toMatchObject({ datas: ["2027-01-24", "2027-01-25"] });
  });

  it("feriado que ele cadastrou conta", () => {
    const ajustes: HolidayOverride[] = [{ action: "add", date: "2027-03-08", name: "Folga" }];
    const s = semana("2027-03-07", "2027-03-03T12:00", { ajustes });
    expect(s.ida).toMatchObject({ datas: ["2027-03-07", "2027-03-08", "2027-03-09"] });
  });

  it("sem pontos facultativos no perfil, o Carnaval é cobrado, mesmo sendo feriado no Rio", () => {
    for (const p of [PERFIL_RIO, PERFIL_SP]) {
      const s = semana("2027-02-07", "2027-02-03T12:00", { perfil: { ...p, showOptional: false } });
      expect(s.feriados).toEqual(["Carnaval (Rio de Janeiro)"]);
      expect(s.ida).toMatchObject({ tipo: "falta", datas: ["2027-02-07", "2027-02-08"] });
    }
  });
});

describe("rotina em que não dá para saber onde a pessoa trabalha: tudo como antes", () => {
  const monitor = (id: string, rota: "rioSp" | "spRio", dias: number[]): MonitorDaRotina => ({
    id,
    active: true,
    origin: PONTE_AEREA[rota].origin,
    destination: PONTE_AEREA[rota].destination,
    rule: {
      kind: "weekly",
      slots: dias.map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
    },
  });
  it.each([
    ["terça e quinta", [2], [4]],
    ["segunda e quarta", [1], [3]],
    ["segunda e terça", [1], [2]],
    ["terça e quarta", [2], [3]],
    ["quarta e quinta", [3], [4]],
    ["duas viagens por semana", [1, 4], [3, 5]],
    ["duas viagens coladas", [1, 3], [2, 4]],
  ])("%s", (_, ida, volta) => {
    const base = {
      ...entrada("2027-02-01T12:00", {}),
      rotina: rotinaDe(
        [monitor("i", "rioSp", ida), monitor("v", "spRio", volta)],
        "Rio de Janeiro",
      )!,
      quantas: 4,
    };
    const trechos = (holidays: typeof base.holidays) =>
      proximasSemanas({ ...base, holidays }).map((s) => [s.ida, s.volta]);
    expect(trechos(base.holidays)).toEqual(trechos([]));
  });
});

it("com a volta comprada para quarta de Cinzas, a ida não é oferecida para depois dela", () => {
  const flights = [voo("2027-02-10T19:00", "CGH>SDU")];
  const s = semana("2027-02-07", "2027-02-03T12:00", { flights });
  expect(s.ida).toMatchObject({
    datas: ["2027-02-07", "2027-02-08", "2027-02-09", "2027-02-10"],
  });
});

it("com um sentido só na rotina, o feriado aparece e nada mais muda", () => {
  const [s] = proximasSemanas({
    ...entrada("2027-01-23T12:00", {}),
    rotina: rotinaDe([MONITORES[0]], "Rio de Janeiro")!,
    quantas: 1,
  });
  expect(s.feriados).toEqual(["Aniversário da Cidade (São Paulo)"]);
  expect(s.ida).toMatchObject({ datas: ["2027-01-24", "2027-01-25"] });
});
