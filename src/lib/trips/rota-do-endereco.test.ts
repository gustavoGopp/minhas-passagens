import { describe, expect, it } from "vitest";
import { rotaDoEndereco } from "./rota-do-endereco";

// Nova passagem aberta por "Adicionar trecho": ?de=CGH&para=GIG preenche o trecho 1.
describe("rota que veio no endereço de Nova passagem", () => {
  it("dois códigos de aeroporto", () => {
    expect(rotaDoEndereco({ de: "CGH", para: "GIG" })).toEqual({ de: "CGH", para: "GIG" });
  });

  it("só a origem", () => {
    expect(rotaDoEndereco({ de: "SSA" })).toEqual({ de: "SSA", para: "" });
  });

  it("letras minúsculas viram maiúsculas", () => {
    expect(rotaDoEndereco({ de: "cgh", para: "sdu" })).toEqual({ de: "CGH", para: "SDU" });
  });

  it("valor que não é código de aeroporto: ignorado, sem preencher nada", () => {
    expect(rotaDoEndereco({})).toBeNull();
    expect(rotaDoEndereco({ de: "São Paulo", para: "GIG" })).toBeNull();
    expect(rotaDoEndereco({ de: "CGH", para: "<b>" })).toEqual({ de: "CGH", para: "" });
    expect(rotaDoEndereco({ de: ["CGH", "GRU"] })).toBeNull();
  });
});
