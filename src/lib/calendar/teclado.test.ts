import { describe, expect, it } from "vitest";
import { diaComFoco, diaVizinho } from "./teclado";

// Dezembro de 2026: dia 1 é terça; dia 31 é quinta.
describe("setas na grade do mês", () => {
  it("lados andam um dia; cima e baixo, uma semana", () => {
    expect(diaVizinho("2026-12-09", "ArrowRight")).toBe("2026-12-10");
    expect(diaVizinho("2026-12-09", "ArrowLeft")).toBe("2026-12-08");
    expect(diaVizinho("2026-12-09", "ArrowDown")).toBe("2026-12-16");
    expect(diaVizinho("2026-12-09", "ArrowUp")).toBe("2026-12-02");
  });

  it("Início e Fim vão ao domingo e ao sábado da mesma semana", () => {
    expect(diaVizinho("2026-12-09", "Home")).toBe("2026-12-06");
    expect(diaVizinho("2026-12-09", "End")).toBe("2026-12-12");
  });

  it("não sai do mês: na borda, fica onde está", () => {
    expect(diaVizinho("2026-12-01", "ArrowLeft")).toBeNull();
    expect(diaVizinho("2026-12-31", "ArrowRight")).toBeNull();
    expect(diaVizinho("2026-12-03", "ArrowUp")).toBeNull();
    expect(diaVizinho("2026-12-28", "ArrowDown")).toBeNull();
    // A semana do dia 1 começa em novembro: Início vai ao dia 1.
    expect(diaVizinho("2026-12-03", "Home")).toBe("2026-12-01");
    // A última semana acaba em janeiro: Fim vai ao dia 31.
    expect(diaVizinho("2026-12-29", "End")).toBe("2026-12-31");
  });

  it("outra tecla: nada", () => {
    expect(diaVizinho("2026-12-09", "Enter")).toBeNull();
    expect(diaVizinho("2026-12-09", "a")).toBeNull();
  });
});

describe("o dia que entra na ordem do Tab", () => {
  it("o dia aberto, se for do mês", () => {
    expect(diaComFoco(2026, 12, "2026-12-02", "2026-12-20")).toBe("2026-12-20");
  });
  it("senão hoje, se for do mês", () => {
    expect(diaComFoco(2026, 12, "2026-12-02", null)).toBe("2026-12-02");
    expect(diaComFoco(2026, 12, "2026-12-02", "2027-01-05")).toBe("2026-12-02");
  });
  it("senão o dia 1", () => {
    expect(diaComFoco(2027, 2, "2026-12-02", null)).toBe("2027-02-01");
  });
});
