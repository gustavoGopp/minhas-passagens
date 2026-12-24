import { describe, expect, it } from "vitest";
import { datasResolvidas, diasDeVooNoTrecho, pernaDaSemana } from "./resolvidas";
import type { MonitorRule } from "./types";

// Tabela 2 da segunda entrega (avisos de preço do que já foi comprado):
// https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT
const IDA: MonitorRule = {
  kind: "weekly",
  slots: [
    { weekday: 1, from: "00:00", to: "08:00" },
    { weekday: 0, from: "12:00", to: "23:59" },
  ],
};
const ALVOS = ["2027-01-10", "2027-01-11", "2027-01-17", "2027-01-18"];

const voo = {
  airline: "G3",
  origin: "SDU",
  destination: "CGH",
  departs_at: "2027-01-11T10:00:00Z",
  status: "active",
};
const RJ_SP = { origin: "SDU", destination: "CGH" };

describe("dias de voo da pessoa no trecho", () => {
  it("conta o voo ativo, no dia local do aeroporto", () => {
    expect(diasDeVooNoTrecho([voo], RJ_SP)).toEqual(["2027-01-11"]);
    // 01:30 UTC do dia 12 ainda é dia 11 no Rio.
    expect(diasDeVooNoTrecho([{ ...voo, departs_at: "2027-01-12T01:30:00Z" }], RJ_SP)).toEqual([
      "2027-01-11",
    ]);
  });

  it("GIG → GRU também leva do Rio a São Paulo", () => {
    expect(diasDeVooNoTrecho([{ ...voo, origin: "GIG", destination: "GRU" }], RJ_SP)).toEqual([
      "2027-01-11",
    ]);
  });

  it("não conta ônibus, passagem cancelada, nem o sentido contrário", () => {
    const fora = [
      { ...voo, airline: "BUS" },
      { ...voo, status: "cancelled" },
      { ...voo, origin: "CGH", destination: "SDU" },
    ];
    expect(diasDeVooNoTrecho(fora, RJ_SP)).toEqual([]);
  });

  it("aeroporto fora da lista só casa com ele mesmo", () => {
    const x = { origin: "XXA", destination: "XXB" };
    expect(diasDeVooNoTrecho([{ ...voo, ...x }], x)).toHaveLength(1);
    expect(diasDeVooNoTrecho([{ ...voo, ...x, destination: "XXC" }], x)).toEqual([]);
  });
});

describe("a que semana pertence um voo", () => {
  it("fica com a ida mais próxima: terça é da segunda, sábado é do domingo seguinte", () => {
    const semana = ["2027-01-10", "2027-01-11"];
    for (const dia of ["2027-01-09", "2027-01-10", "2027-01-11", "2027-01-12"])
      expect(pernaDaSemana([0, 1], dia)).toEqual(semana);
    expect(pernaDaSemana([1, 0], "2027-01-16")).toEqual(["2027-01-17", "2027-01-18"]);
  });

  it("dias que cruzam o sábado ficam na mesma perna", () => {
    expect(pernaDaSemana([5, 6, 0], "2027-01-10")).toEqual([
      "2027-01-08",
      "2027-01-09",
      "2027-01-10",
    ]);
  });

  it("um dia só na semana", () => {
    expect(pernaDaSemana([4], "2027-01-15")).toEqual(["2027-01-14"]);
  });

  it("sem dia nenhum, nada", () => {
    expect(pernaDaSemana([], "2027-01-15")).toEqual([]);
  });
});

describe("datas do monitor já resolvidas", () => {
  const resolvidas = (rule: MonitorRule, alvos: string[], dias: string[]) =>
    [...datasResolvidas(rule, alvos, dias)].sort();

  it("linhas 1 e 2: a ida de segunda resolve a segunda e o domingo da mesma semana", () => {
    expect(resolvidas(IDA, ALVOS, ["2027-01-11"])).toEqual(["2027-01-10", "2027-01-11"]);
  });

  it("a ida comprada para a terça, fora do horário de sempre, resolve a semana", () => {
    expect(resolvidas(IDA, ALVOS, ["2027-01-12"])).toEqual(["2027-01-10", "2027-01-11"]);
  });

  it("sem voo comprado, nenhuma data está resolvida", () => {
    expect(resolvidas(IDA, ALVOS, [])).toEqual([]);
  });

  it("feriadão: comprar a véspera resolve também o primeiro dia, e só ele", () => {
    const rule: MonitorRule = {
      kind: "holiday",
      leg: "outbound",
      window: { from: "18:00", to: "23:59" },
    };
    const alvos = ["2027-02-05", "2027-02-06", "2027-03-25", "2027-03-26"];
    expect(resolvidas(rule, alvos, ["2027-02-05"])).toEqual(["2027-02-05", "2027-02-06"]);
    expect(resolvidas(rule, alvos, ["2027-02-07"])).toEqual([]);
  });

  it("datas fixas: só o próprio dia", () => {
    const rule: MonitorRule = {
      kind: "dates",
      ranges: [{ start: "2027-01-10", end: "2027-01-12", from: "00:00", to: "23:59" }],
    };
    const alvos = ["2027-01-10", "2027-01-11", "2027-01-12"];
    expect(resolvidas(rule, alvos, ["2027-01-11"])).toEqual(["2027-01-11"]);
  });
});
