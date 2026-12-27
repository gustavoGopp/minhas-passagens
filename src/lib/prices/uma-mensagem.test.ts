import { describe, expect, it } from "vitest";
import { avisoDosPrecos, type PrecosDoMonitor } from "./alerts";

// Exemplos 1 e 3 dos 16 aprovados pelo dono em 26/12/2026:
// https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss
const NB = "\u00a0";
const monitor = (
  id: string,
  rota: string,
  precos: [string, number][],
  daRotina = true,
): PrecosDoMonitor => {
  const [origin, destination] = rota.split(">");
  return {
    rota: { id, origin, destination, daRotina },
    items: precos.map(([date, priceCents]) => ({
      date,
      signals: ["at_target"],
      offer: {
        date,
        time: "18:00",
        origin,
        destination,
        airline: "LA",
        flightNumber: "LA3000",
        priceCents,
        currency: "BRL",
        transfers: 0,
        durationMin: null,
        foundAt: null,
      },
    })),
  };
};

describe("mensagem de preço", () => {
  it("exemplo 1: um preço, com Comprar e Não viajo na semana do voo", () => {
    const m = avisoDosPrecos([monitor("m1", "CGH>SDU", [["2027-02-11", 24800]])]);
    expect(m.title).toContain(`R$${NB}248`);
    expect(m.buyPath).toMatch(/^\/app\/comprar\?/);
    expect(m.botoes).toEqual([{ rotulo: "Não viajo", href: "/app/semanas?dia=2027-02-11" }]);
  });

  it("duas datas no mesmo monitor: Comprar e Não viajo falam do mesmo voo, o mais barato", () => {
    const m = avisoDosPrecos([
      monitor("m1", "CGH>SDU", [
        ["2027-02-11", 24900],
        ["2027-02-18", 23000],
      ]),
    ]);
    expect(m.buyPath).toContain("dia=2027-02-18");
    expect(m.botoes[0].href).toBe("/app/semanas?dia=2027-02-18");
  });

  it("monitor de datas soltas não tem semana para marcar", () => {
    const m = avisoDosPrecos([monitor("m1", "CGH>SDU", [["2027-02-11", 24800]], false)]);
    expect(m.botoes).toEqual([]);
  });

  it("exemplo 3: três preços de monitores diferentes numa mensagem, do mais barato ao mais caro", () => {
    const m = avisoDosPrecos([
      monitor("m1", "CGH>SDU", [["2027-02-11", 24800]]),
      monitor("m2", "SDU>CGH", [["2027-02-14", 23000]]),
      monitor("m3", "GRU>GIG", [["2027-02-19", 25500]], false),
    ]);
    expect(m.title).toBe(`3 preços no seu teto, a partir de R$${NB}230,00`);
    const linhas = m.body.split("\n");
    expect(linhas.filter((l) => l.includes("→"))).toEqual(["SDU → CGH", "CGH → SDU", "GRU → GIG"]);
    expect(linhas).toHaveLength(6);
    expect(m.path).toBe("/app/monitor");
    // O botão Comprar é o do mais barato.
    expect(m.buyPath).toContain("dia=2027-02-14");
  });
});
