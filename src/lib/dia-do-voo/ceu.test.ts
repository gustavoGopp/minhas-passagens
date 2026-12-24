import { describe, expect, it } from "vitest";
import { CENAS, ceuDe, LUZES } from "./ceu";

describe("o céu segue a hora da saída e a cidade de onde sai", () => {
  it.each([
    ["07:00", "manha"],
    ["12:00", "dia"],
    ["19:00", "por-do-sol"],
    ["21:00", "noite"],
    ["00:30", "noite"],
    ["05:30", "amanhecer"],
  ])("%s: %s", (hora, luz) => {
    expect(ceuDe("SDU", hora).luz).toBe(luz);
  });

  it("Rio, São Paulo (com Guarulhos) e um desenho neutro para as outras", () => {
    expect(["GIG", "CGH", "GRU", "SSA", "ZZZ"].map((a) => ceuDe(a, "07:00").cena)).toEqual([
      "rio",
      "sao-paulo",
      "sao-paulo",
      "outra",
      "outra",
    ]);
  });

  it("toda cor usada nos desenhos existe em todas as luzes", () => {
    const usadas = new Set(
      Object.values(CENAS).flatMap((s) =>
        [...s.matchAll(/var\(--([a-z0-9-]+)\)/g)].map((m) => m[1]),
      ),
    );
    for (const [nome, cores] of Object.entries(LUZES))
      for (const cor of usadas)
        if (cor !== "sol-x" && cor !== "sol-y")
          expect(cores, `${nome}: ${cor}`).toHaveProperty(cor);
  });
});
