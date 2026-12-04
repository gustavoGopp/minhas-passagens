import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { MonitorRule } from "@/lib/prices/types";
import { temPonteAerea } from "./ponte-aerea";

// M4 da auditoria de telas: com os dois sentidos já criados, o atalho não cria mais dois iguais.
const monitor = (origin: string, destination: string, rule: MonitorRule, active = true) => ({
  origin,
  destination,
  rule,
  active,
});
const rioSp = monitor("SDU", "CGH", PONTE_AEREA.rioSp.rule);
const spRio = monitor("CGH", "SDU", PONTE_AEREA.spRio.rule);

describe("já tem a ponte aérea semanal nos dois sentidos", () => {
  it("nenhum monitor: não", () => {
    expect(temPonteAerea([])).toBe(false);
  });

  it("só RJ → SP: não", () => {
    expect(temPonteAerea([rioSp])).toBe(false);
  });

  it("os dois sentidos: sim", () => {
    expect(temPonteAerea([spRio, rioSp])).toBe(true);
  });

  it("um deles pausado: sim (o atalho criaria um igual)", () => {
    expect(temPonteAerea([rioSp, { ...spRio, active: false }])).toBe(true);
  });

  it("janelas em outra ordem: sim", () => {
    const invertido: MonitorRule = {
      kind: "weekly",
      slots: [...PONTE_AEREA.rioSp.rule.slots].reverse(),
    };
    expect(temPonteAerea([monitor("SDU", "CGH", invertido), spRio])).toBe(true);
  });

  it("uma janela diferente: não (o atalho cria outra coisa)", () => {
    const outra: MonitorRule = {
      kind: "weekly",
      slots: [
        { weekday: 1, from: "00:00", to: "09:00" },
        { weekday: 0, from: "12:00", to: "23:59" },
      ],
    };
    expect(temPonteAerea([monitor("SDU", "CGH", outra), spRio])).toBe(false);
  });

  it("outra rota com as mesmas janelas: não", () => {
    expect(temPonteAerea([monitor("GIG", "CGH", PONTE_AEREA.rioSp.rule), spRio])).toBe(false);
  });

  it("datas fixas na mesma rota: não", () => {
    const datas: MonitorRule = {
      kind: "dates",
      ranges: [{ start: "2026-12-10", end: "2026-12-10", from: "00:00", to: "23:59" }],
    };
    expect(temPonteAerea([monitor("SDU", "CGH", datas), spRio])).toBe(false);
  });
});
