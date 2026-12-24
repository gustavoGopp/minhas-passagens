import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "./rule";
import type { MonitorRule } from "./types";
import { ganhouDatasNovas, jaPassou, vencidos } from "./vencidos";

// Monitor de datas escolhidas com todas as datas no passado (issue 133): para de checar.

const datas = (...pares: [string, string][]): MonitorRule => ({
  kind: "dates",
  ranges: pares.map(([start, end]) => ({ start, end, from: "00:00", to: "23:59" })),
});
const HOJE = "2026-12-24";

describe("jaPassou", () => {
  it.each([
    [
      "todas antes de hoje",
      datas(["2026-12-10", "2026-12-12"], ["2026-12-20", "2026-12-23"]),
      true,
    ],
    ["a última é hoje", datas(["2026-12-10", "2026-12-24"]), false],
    ["uma ainda vem", datas(["2026-12-10", "2026-12-10"], ["2027-01-05", "2027-01-05"]), false],
    ["fora do horizonte, mas no futuro", datas(["2027-11-01", "2027-11-01"]), false],
    ["sem data escolhida", datas(["", ""]), false],
    ["semanal nunca vence", PONTE_AEREA.rioSp.rule as MonitorRule, false],
  ])("%s", (_nome, regra, esperado) => {
    expect(jaPassou(regra, HOJE)).toBe(esperado);
  });
});

describe("vencidos: o que a limpeza diária pausa", () => {
  it("só os de datas passadas; um dia de folga por causa do fuso", () => {
    const linhas = [
      { id: "velho", rule: datas(["2026-12-10", "2026-12-10"]) },
      { id: "ontem", rule: datas(["2026-12-23", "2026-12-23"]) },
      { id: "futuro", rule: datas(["2027-01-05", "2027-01-05"]) },
      { id: "semanal", rule: PONTE_AEREA.rioSp.rule as MonitorRule },
    ];
    // 24/12 às 00:30 UTC ainda é 23/12 no Brasil: o de 23/12 fica para o dia seguinte.
    expect(vencidos(linhas, "2026-12-24T00:30:00Z")).toEqual(["velho"]);
    expect(vencidos(linhas, "2026-12-25T00:30:00Z")).toEqual(["velho", "ontem"]);
  });
});

describe("ganhouDatasNovas: editar um monitor vencido o religa", () => {
  const passou = datas(["2026-12-10", "2026-12-10"]);
  const vem = datas(["2027-01-10", "2027-01-10"]);
  it.each([
    ["trocou por data que vem", passou, vem, true],
    ["virou semanal", passou, PONTE_AEREA.rioSp.rule as MonitorRule, true],
    ["continua no passado", passou, datas(["2026-12-11", "2026-12-11"]), false],
    ["não estava vencido: a pausa é da pessoa", vem, datas(["2027-01-11", "2027-01-11"]), false],
  ])("%s", (_nome, antes, depois, esperado) => {
    expect(ganhouDatasNovas(antes, depois, HOJE)).toBe(esperado);
  });
});
