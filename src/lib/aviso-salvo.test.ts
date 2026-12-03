import { describe, expect, it } from "vitest";
import { avisoDeSalvo, semParametro } from "./aviso-salvo";

describe("texto do aviso de salvo, a partir do endereço", () => {
  it("passagem e monitor", () => {
    expect(avisoDeSalvo("passagem", "1")).toBe("Passagem salva.");
    expect(avisoDeSalvo("monitor", "1")).toBe("Monitor salvo.");
  });

  it("preferências de aviso", () => {
    expect(avisoDeSalvo("preferencias", "1")).toBe("Preferências salvas.");
  });

  it("várias passagens de uma vez", () => {
    expect(avisoDeSalvo("passagens", "1")).toBe("1 passagem salva.");
    expect(avisoDeSalvo("passagens", "3")).toBe("3 passagens salvas.");
  });

  it("valor de fora do app que não é um número pequeno: nada", () => {
    expect(avisoDeSalvo("passagem", undefined)).toBeNull();
    expect(avisoDeSalvo("passagem", "sim")).toBeNull();
    expect(avisoDeSalvo("passagens", "0")).toBeNull();
    expect(avisoDeSalvo("passagens", "99999")).toBeNull();
    expect(avisoDeSalvo("passagens", "<b>2</b>")).toBeNull();
  });
});

describe("endereço sem o parâmetro do aviso", () => {
  it("tira só ele e mantém o resto", () => {
    expect(semParametro("/app/passagens/abc?salvo=1", "salvo")).toBe("/app/passagens/abc");
    expect(semParametro("/app/passagens?q=sdu&salvas=2", "salvas")).toBe("/app/passagens?q=sdu");
    expect(semParametro("/app/monitor/x?salvo=1#preco", "salvo")).toBe("/app/monitor/x#preco");
    expect(semParametro("/app", "salvo")).toBe("/app");
  });
});
