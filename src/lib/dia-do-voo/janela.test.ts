import { describe, expect, it } from "vitest";
import { cidadeCurta, JANELAS, janelaDe } from "./janela";

describe("a janela de cada viagem", () => {
  it("mostra a cidade de onde se sai, na luz da hora da saída", () => {
    expect(janelaDe("SDU", "07:00")).toMatchObject({ cena: "rio", luz: "manha" });
    expect(janelaDe("GIG", "12:00")).toMatchObject({ cena: "rio", luz: "dia" });
    expect(janelaDe("CGH", "19:00")).toMatchObject({ cena: "sao-paulo", luz: "por-do-sol" });
    expect(janelaDe("GRU", "21:00")).toMatchObject({ cena: "sao-paulo", luz: "noite" });
    expect(janelaDe("SSA", "05:30")).toMatchObject({ cena: "outra", luz: "amanhecer" });
  });

  it("o sol fica sempre dentro da janela, acima da água", () => {
    for (let h = 0; h < 24; h++) {
      const { x, y } = janelaDe("SDU", `${String(h).padStart(2, "0")}:30`);
      expect(x, `${h}h30`).toBeGreaterThanOrEqual(6);
      expect(x, `${h}h30`).toBeLessThanOrEqual(34);
      expect(y, `${h}h30`).toBeGreaterThanOrEqual(6);
      expect(y, `${h}h30`).toBeLessThanOrEqual(34);
    }
  });

  it("todo desenho existe e não repete identificador (várias janelas na mesma tela)", () => {
    for (const cena of ["rio", "sao-paulo", "outra"]) {
      expect(JANELAS[cena]).toContain("<svg");
      expect(JANELAS[cena]).not.toMatch(/\sid=/);
    }
  });

  it("diz a cidade em palavras curtas; código desconhecido fica como está", () => {
    expect(cidadeCurta("SDU")).toBe("Rio");
    expect(cidadeCurta("GIG")).toBe("Rio");
    expect(cidadeCurta("CGH")).toBe("São Paulo");
    expect(cidadeCurta("SSA")).toBe("Salvador");
    expect(cidadeCurta("ZZZ")).toBe("ZZZ");
  });
});
