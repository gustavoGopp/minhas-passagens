import { describe, expect, it } from "vitest";
import { alertMessage, type PriceAlertItem } from "./alerts";
import { avisoDeOnibus, datasComOnibus, type TrechoDeOnibus } from "./onibus-no-dia";
import type { Offer } from "./types";

/**
 * Tabela de exemplos (para aprovação do dono): quando um preço de voo ganha o
 * destaque "você tem ônibus nesse dia: vale trocar".
 *
 * Ônibus de exemplo: quinta, 14/01/2027, 22:50, São Paulo → Rio (CGH → SDU).
 * O ônibus noturno chega na manhã seguinte, então o voo do dia seguinte também troca.
 */
const QUI_22H50 = "2027-01-15T01:50:00.000Z"; // 14/01 22:50 em São Paulo
const onibus = (over: Partial<TrechoDeOnibus> = {}): TrechoDeOnibus => ({
  airline: "BUS",
  origin: "CGH",
  destination: "SDU",
  departs_at: QUI_22H50,
  status: "active",
  ...over,
});
const CGH_SDU = { origin: "CGH", destination: "SDU" };
const AGORA = "2026-11-30T12:00:00.000Z";

describe("voo barato em dia de ônibus", () => {
  it.each([
    // [caso, trecho que a pessoa tem, monitor, data do voo, destaca?]
    ["voo no mesmo dia do ônibus", onibus(), CGH_SDU, "2027-01-14", true],
    ["voo na manhã seguinte", onibus(), CGH_SDU, "2027-01-15", true],
    [
      "ônibus que ela não vai pegar",
      onibus({ sem_uso: "outro_jeito" }),
      CGH_SDU,
      "2027-01-14",
      false,
    ],
    ["voo dois dias depois", onibus(), CGH_SDU, "2027-01-16", false],
    ["voo na véspera", onibus(), CGH_SDU, "2027-01-13", false],
    ["sentido contrário", onibus(), { origin: "SDU", destination: "CGH" }, "2027-01-14", false],
    [
      "outro aeroporto (Galeão)",
      onibus(),
      { origin: "CGH", destination: "GIG" },
      "2027-01-14",
      false,
    ],
    ["ônibus cancelado", onibus({ status: "cancelled" }), CGH_SDU, "2027-01-14", false],
    [
      "o que a pessoa tem é voo, não ônibus",
      onibus({ airline: "AD" }),
      CGH_SDU,
      "2027-01-14",
      false,
    ],
  ] as const)("%s", (_caso, trecho, monitor, data, destaca) => {
    expect(datasComOnibus([trecho], monitor, AGORA).has(data)).toBe(destaca);
  });

  it("ônibus que já partiu não destaca nada", () => {
    expect(datasComOnibus([onibus()], CGH_SDU, "2027-01-15T02:00:00.000Z").size).toBe(0);
  });

  it("o dia é o do lugar de partida, não o do servidor", () => {
    // 21:30 em São Paulo no dia 14 já é dia 15 em UTC.
    const d = datasComOnibus([onibus({ departs_at: "2027-01-15T00:30:00.000Z" })], CGH_SDU, AGORA);
    expect([...d].sort()).toEqual(["2027-01-14", "2027-01-15"]);
  });

  it("o aviso de preço diz em que data há ônibus", () => {
    const oferta = (date: string, priceCents: number): Offer => ({
      date,
      time: "19:05",
      origin: "CGH",
      destination: "SDU",
      airline: "AD",
      flightNumber: "4001",
      priceCents,
      currency: "BRL",
      transfers: 0,
      durationMin: 65,
      foundAt: null,
      bookingUrl: null,
    });
    const itens: PriceAlertItem[] = [
      { date: "2027-01-14", offer: oferta("2027-01-14", 23000), signals: ["at_target"] },
      { date: "2027-01-21", offer: oferta("2027-01-21", 24000), signals: ["at_target"] },
    ];
    const monitor = { id: "m1", ...CGH_SDU };
    const comOnibus = alertMessage(monitor, itens, new Set(["2027-01-14"]));
    const [l1, l2] = comOnibus.body.split("\n");
    expect(l1).toContain("você tem ônibus nesse dia: vale trocar");
    expect(l2).not.toContain("ônibus");
    expect(alertMessage(monitor, itens).body).not.toContain("ônibus");
  });

  // "Vale trocar" só com o voo no preço-alvo. Fora do alvo, o aviso só lembra do ônibus.
  it.each([
    [["at_target"], "você tem ônibus nesse dia: vale trocar"],
    [["at_target", "lowest_seen"], "você tem ônibus nesse dia: vale trocar"],
    [["near_target"], "você tem ônibus nesse dia"],
    [["lowest_seen"], "você tem ônibus nesse dia"],
    [["below_avg30"], "você tem ônibus nesse dia"],
  ] as const)('sinais %j: termina com "%s"', (signals, fim) => {
    const offer = {
      date: "2027-01-14",
      time: "19:05",
      origin: "CGH",
      destination: "SDU",
      airline: "AD",
      flightNumber: "4001",
      priceCents: 90000,
      currency: "BRL",
      transfers: 0,
      durationMin: 65,
      foundAt: null,
      bookingUrl: null,
    };
    const { body } = alertMessage(
      { id: "m1", ...CGH_SDU },
      [{ date: "2027-01-14", offer, signals: [...signals] }],
      new Set(["2027-01-14"]),
    );
    expect(body.endsWith(fim)).toBe(true);
  });

  it("a etiqueta da tela segue a mesma regra", () => {
    expect(avisoDeOnibus(true)).toBe("você tem ônibus nesse dia: vale trocar");
    expect(avisoDeOnibus(false)).toBe("você tem ônibus nesse dia");
  });
});
