import { describe, expect, it } from "vitest";
import { groupByLocalMonth } from "./summary";

// Agrupamento da lista de Passagens por mês, no horário local do aeroporto de partida.
const voo = (id: string, origin: string, departs_at: string) => ({ id, origin, departs_at });

describe("groupByLocalMonth", () => {
  it("junta os voos do mesmo mês e mantém a ordem recebida", () => {
    const lista = [
      voo("a", "SDU", "2026-12-01T10:00:00Z"),
      voo("b", "CGH", "2026-12-04T22:00:00Z"),
      voo("c", "SDU", "2027-01-02T19:00:00Z"),
    ];
    expect(groupByLocalMonth(lista, 2026)).toEqual([
      { mes: "2026-12", rotulo: "Dezembro", items: [lista[0], lista[1]] },
      { mes: "2027-01", rotulo: "Janeiro de 2027", items: [lista[2]] },
    ]);
  });

  it("usa o horário local do aeroporto: 23h de 31/12 em São Paulo ainda é dezembro", () => {
    // 2027-01-01T02:00Z é 31/12 às 23h em Brasília.
    const lista = [voo("a", "CGH", "2027-01-01T02:00:00Z")];
    expect(groupByLocalMonth(lista, 2026).map((g) => g.mes)).toEqual(["2026-12"]);
  });

  it("põe o ano no rótulo só quando não é o ano de agora", () => {
    const lista = [voo("a", "SDU", "2025-11-20T12:00:00Z")];
    expect(groupByLocalMonth(lista, 2026)[0].rotulo).toBe("Novembro de 2025");
    expect(groupByLocalMonth(lista, 2025)[0].rotulo).toBe("Novembro");
  });

  it("lista vazia não tem grupo", () => {
    expect(groupByLocalMonth([], 2026)).toEqual([]);
  });
});
