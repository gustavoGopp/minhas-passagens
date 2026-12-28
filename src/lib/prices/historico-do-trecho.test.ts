import { describe, expect, test } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { nearThreshold } from "./alerts";
import {
  alvoParaOTeto,
  nosHorarios,
  precosDoTrecho,
  quemMuda,
  tetoDoTrecho,
  type LinhaDoGoogle,
  type LinhaObservada,
  type MonitorDoTrecho,
} from "./historico-do-trecho";

const monitor = (m: Partial<MonitorDoTrecho> = {}): MonitorDoTrecho => ({
  id: "m1",
  origin: "SDU",
  destination: "CGH",
  kind: "weekly",
  active: true,
  // Segunda de manhã.
  rule: { kind: "weekly", slots: [{ weekday: 1, from: "05:00", to: "08:00" }] },
  target_cents: 25000,
  margin_cents: 1000,
  margin_pct: null,
  allow_connections: false,
  ...m,
});
const voo = (hora: string, centavos: number, paradas = 0) => ({
  hora,
  cia: "G3",
  centavos,
  paradas,
});
// 05/04/2027 é uma segunda.
const google = (l: Partial<LinhaDoGoogle> = {}): LinhaDoGoogle => ({
  origin: "SDU",
  destination: "CGH",
  flight_date: "2027-04-05",
  visto_em: "2026-12-26",
  voos: [],
  voos_com_conexao: null,
  ...l,
});
const observada = (l: Partial<LinhaObservada> = {}): LinhaObservada => ({
  origin: "SDU",
  destination: "CGH",
  flight_date: "2027-04-05",
  departs_local: "2027-04-05T07:00:00",
  price_cents: 30000,
  transfers: 0,
  near_holiday: false,
  observed_at: "2026-12-20T10:00:00Z",
  ...l,
});
const precos = (e: {
  google?: LinhaDoGoogle[];
  observadas?: LinhaObservada[];
  monitores?: MonitorDoTrecho[];
}) =>
  precosDoTrecho(
    { origin: "SDU", destination: "CGH" },
    {
      google: e.google ?? [],
      observadas: e.observadas ?? [],
      monitores: e.monitores ?? [monitor()],
      holidays: [],
    },
  );

describe("os preços que valem para comparar", () => {
  test("do Google: só voo direto, nos horários dele", () => {
    const voos = [
      voo("06:00", 28000),
      voo("07:30", 26000),
      voo("12:00", 19000),
      voo("06:30", 15000, 1),
    ];
    expect(precos({ google: [google({ voos })] }).map((p) => p.cents)).toEqual([28000, 26000]);
  });

  test("com monitor que aceita conexão, a busca com conexão também vale", () => {
    const g = [google({ voos_com_conexao: [voo("06:30", 15000, 1)] })];
    expect(precos({ google: g })).toEqual([]);
    expect(precos({ google: g, monitores: [monitor({ allow_connections: true })] })).toEqual([
      { data: "2027-04-05", vistoEm: "2026-12-26", cents: 15000 },
    ]);
  });

  test("o preço da manhã da rotina conta, se foi pedido nos horários de hoje e sem os voos", () => {
    const manha = (filtro: string, l: Partial<LinhaDoGoogle> = {}) =>
      google({ voos: null, no_horario: { centavos: 30400, filtro }, ...l });
    expect(precos({ google: [manha("5,7||direto")] })).toEqual([
      { data: "2027-04-05", vistoEm: "2026-12-26", cents: 30400 },
    ]);
    expect(precos({ google: [manha("12,23||direto")] })).toEqual([]);
    const aberta = manha("5,7||direto", { voos: [voo("06:00", 32000)] });
    expect(precos({ google: [aberta] }).map((p) => p.cents)).toEqual([32000]);
  });

  test("do que as checagens guardaram: horário, conexão e feriado", () => {
    const o = [
      observada(),
      observada({ departs_local: "2027-04-05T09:00:00" }),
      observada({ transfers: 1 }),
      observada({ near_holiday: true }),
    ];
    expect(precos({ observadas: o })).toEqual([
      { data: "2027-04-05", vistoEm: "2026-12-20", cents: 30000 },
    ]);
  });

  test("o dia em que foi visto é o do aeroporto, não o de Londres", () => {
    const o = observada({ observed_at: "2026-12-21T01:30:00Z" });
    expect(precos({ observadas: [o] })[0].vistoEm).toBe("2026-12-20");
  });

  test("outro trecho e perto de feriado ficam fora", () => {
    const voos = [voo("06:00", 28000)];
    expect(precos({ google: [google({ voos, origin: "CGH", destination: "SDU" })] })).toEqual([]);
    // 19/04/2027 é a segunda antes de Tiradentes (21/04).
    const noFeriado = precosDoTrecho(
      { origin: "SDU", destination: "CGH" },
      {
        google: [google({ voos, flight_date: "2027-04-19" })],
        observadas: [],
        monitores: [monitor()],
        holidays: getHolidays(2027),
      },
    );
    expect(noFeriado).toEqual([]);
  });

  test("monitor parado não dá horário; monitor de datas dá, nas datas dele", () => {
    expect(nosHorarios([monitor({ active: false })], "2027-04-05", "06:00")).toBe(false);
    const datas = monitor({
      kind: "dates",
      rule: {
        kind: "dates",
        ranges: [{ start: "2027-04-06", end: "2027-04-07", from: "18:00", to: "23:00" }],
      },
    });
    expect(nosHorarios([datas], "2027-04-06", "19:00")).toBe(true);
    expect(nosHorarios([datas], "2027-04-08", "19:00")).toBe(false);
  });
});

describe("o teto do trecho", () => {
  test("o maior entre os monitores ligados; feriadão fica fora", () => {
    const t = tetoDoTrecho([
      monitor({ id: "a" }),
      monitor({ id: "b" }),
      monitor({ id: "c", target_cents: 20000 }),
      monitor({ id: "d", active: false, target_cents: 90000 }),
      monitor({
        id: "e",
        kind: "holiday",
        target_cents: 80000,
        rule: { kind: "holiday", leg: "outbound", window: { from: "00:00", to: "23:59" } },
      }),
    ]);
    expect(t).toBe(26000);
    expect(tetoDoTrecho([monitor({ active: false })])).toBeNull();
  });

  test("a margem em % nunca deixa o teto abaixo do pedido, nem por um centavo", () => {
    const m = monitor({ margin_cents: null, margin_pct: 15 });
    for (let teto = 15000; teto <= 40000; teto += 100)
      expect(nearThreshold({ ...m, target_cents: alvoParaOTeto(m, teto) })).toBeGreaterThanOrEqual(
        teto,
      );
  });

  test("baixar alcança todo monitor acima do teto novo; subir, só quem usa o maior", () => {
    const lista = [
      monitor({ id: "a" }),
      monitor({ id: "b", target_cents: 24000 }),
      monitor({ id: "c", target_cents: 15000 }),
      monitor({ id: "d", active: false }),
    ];
    expect(quemMuda(lista, "baixar", 20000).map((m) => m.id)).toEqual(["a", "b"]);
    expect(quemMuda(lista, "subir", 37600).map((m) => m.id)).toEqual(["a"]);
  });

  test("o alvo novo deixa o teto exatamente no pedido, com margem em reais, em % ou sem", () => {
    expect(alvoParaOTeto(monitor(), 37600)).toBe(36600);
    expect(alvoParaOTeto(monitor({ margin_cents: null }), 37600)).toBe(37600);
    const pct = alvoParaOTeto(monitor({ margin_cents: null, margin_pct: 10 }), 37600);
    expect(pct + Math.round((pct * 10) / 100)).toBe(37600);
    // Margem maior que o teto pedido: não há alvo possível.
    expect(alvoParaOTeto(monitor({ margin_cents: 40000 }), 37600)).toBeLessThanOrEqual(0);
  });
});
