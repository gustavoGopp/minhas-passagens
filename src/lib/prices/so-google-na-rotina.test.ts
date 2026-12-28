import { describe, expect, it } from "vitest";
import { avaliarOfertas, type Contexto } from "./check";
import type { MonitorConfig, Offer } from "./types";

// "A fonte grátis sai da sua rotina" (dono, 28/12/2026): outra busca na mesma rota pode ver o
// preço dela, mas nos dias da rotina ele não vira aviso.
const monitor: MonitorConfig = {
  id: "feriadoes",
  origin: "CGH",
  destination: "SDU",
  rule: { kind: "weekly", slots: [{ weekday: 4, from: "00:00", to: "23:59" }] },
  horizon_weeks: 21,
  target_cents: 25000,
  margin_cents: 1000,
  margin_pct: null,
  airlines: ["G3"],
  allow_connections: false,
} as MonitorConfig;
const oferta: Offer = {
  date: "2027-03-18",
  time: "19:10",
  origin: "CGH",
  destination: "SDU",
  airline: "G3",
  flightNumber: "G3 1001",
  priceCents: 24200,
  currency: "BRL",
  transfers: 0,
  durationMin: 65,
  foundAt: null,
};
const avisos = (fonte: string, soGoogle?: Contexto["soGoogle"]) =>
  avaliarOfertas(
    monitor,
    [{ date: oferta.date, windows: [{ from: "00:00", to: "23:59" }] }],
    [oferta],
    { now: "2027-03-01T10:00:00Z", holidays: [], history: [], lastAlerted: new Map(), soGoogle },
    () => fonte,
  ).alerts.length;

describe("aviso nos dias da rotina", () => {
  it("o preço da fonte grátis não avisa; o do Google, sim", () => {
    expect(avisos("travelpayouts", () => true)).toBe(0);
    expect(avisos("serpapi", () => true)).toBe(1);
  });

  it("fora dos dias da rotina, a fonte grátis segue avisando", () => {
    expect(avisos("travelpayouts", () => false)).toBe(1);
    expect(avisos("travelpayouts")).toBe(1);
  });
});
