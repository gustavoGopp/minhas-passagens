import { describe, expect, it } from "vitest";
import type { HolidayEvent } from "@/lib/holidays/types";
import { datasResolvidas, pernaDaSemana, voosNoTrecho } from "./resolvidas";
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
const SP_RJ = { origin: "CGH", destination: "SDU" };
const diasDeVooNoTrecho = (...a: Parameters<typeof voosNoTrecho>) =>
  voosNoTrecho(...a).map((v) => v.dia);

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

  it("conexão em São Paulo a caminho de outra cidade não é ida a São Paulo", () => {
    const [rio, sp] = ["GIG", "GRU"];
    const chega = { ...voo, origin: rio, destination: sp, arrives_at: "2027-01-11T11:05:00Z" };
    const segue = { ...voo, origin: sp, destination: "SSA", departs_at: "2027-01-11T14:00:00Z" };
    expect(diasDeVooNoTrecho([chega, segue], RJ_SP)).toEqual([]);
    // Também na volta: quem vem de Lisboa por Guarulhos não estava em São Paulo.
    const deLisboa = {
      ...voo,
      origin: "LIS",
      destination: sp,
      departs_at: "2027-01-14T01:00:00Z",
      arrives_at: "2027-01-14T11:00:00Z",
    };
    const praCasa = { ...voo, origin: sp, destination: rio, departs_at: "2027-01-14T14:00:00Z" };
    expect(diasDeVooNoTrecho([deLisboa, praCasa], SP_RJ)).toEqual([]);
    // Seguir só no dia seguinte, ou voltar no mesmo dia, não é conexão.
    const outroDia = { ...segue, departs_at: "2027-01-12T14:00:00Z" };
    const mesmoDia = { ...voo, ...SP_RJ, departs_at: "2027-01-11T15:00:00Z" };
    expect(diasDeVooNoTrecho([chega, outroDia], RJ_SP)).toEqual(["2027-01-11"]);
    expect(diasDeVooNoTrecho([chega, mesmoDia], RJ_SP)).toEqual(["2027-01-11"]);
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
  const resolvidas = (rule: MonitorRule, alvos: string[], dias: string[], f?: HolidayEvent[]) =>
    [
      ...datasResolvidas(
        rule,
        alvos,
        dias.map((dia) => ({ dia, logoAposAIda: false })),
        f,
      ),
    ].sort();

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
    const paixao = {
      date: "2027-03-26",
      endDate: "2027-03-26",
      name: "Sexta-feira Santa",
      kind: "public",
      source: "br_national",
    } as unknown as HolidayEvent;
    const alvos = ["2027-03-25", "2027-03-26"];
    expect(resolvidas(rule, alvos, ["2027-03-25"], [paixao])).toEqual(alvos);
    expect(resolvidas(rule, alvos, ["2027-03-24"], [paixao])).toEqual([]);
    // Também quando só um dos dois dias está em conta.
    expect(resolvidas(rule, ["2027-03-26"], ["2027-03-25"], [paixao])).toEqual(["2027-03-26"]);
  });

  it("dias distantes do mesmo monitor são viagens diferentes: segunda não resolve a quinta", () => {
    const rule: MonitorRule = {
      kind: "weekly",
      slots: [1, 4].map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
    };
    const alvos = ["2027-01-11", "2027-01-14", "2027-01-18"];
    expect(resolvidas(rule, alvos, ["2027-01-11"])).toEqual(["2027-01-11"]);
  });

  it("bate-volta na segunda: a volta resolve a quinta e a sexta seguintes, não as anteriores", () => {
    const volta: MonitorRule = {
      kind: "weekly",
      slots: [4, 5].map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
    };
    const alvos = ["2027-01-07", "2027-01-08", "2027-01-14", "2027-01-15"];
    const aVolta = { ...voo, ...SP_RJ, departs_at: "2027-01-11T23:00:00Z" };
    const com = (t: (typeof voo)[]) =>
      [...datasResolvidas(volta, alvos, voosNoTrecho(t, SP_RJ))].sort();
    expect(com([voo, aVolta])).toEqual(["2027-01-14", "2027-01-15"]);
    // Sem a ida da segunda, é a volta atrasada da semana anterior.
    expect(com([aVolta])).toEqual(["2027-01-07", "2027-01-08"]);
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
