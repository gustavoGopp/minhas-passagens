import { describe, expect, it } from "vitest";
import { dataDoEndereco, partidaNaData } from "./data-do-endereco";

// "Adicionar passagem nesta data" (Calendário): Nova passagem abre com ?data=2026-12-10.
describe("data que veio no endereço de Nova passagem", () => {
  it("data que existe", () => {
    expect(dataDoEndereco({ data: "2026-12-10" })).toBe("2026-12-10");
  });

  it("valor que não é uma data que existe: ignorado", () => {
    expect(dataDoEndereco({})).toBeNull();
    expect(dataDoEndereco({ data: "2026-02-30" })).toBeNull();
    expect(dataDoEndereco({ data: "10/12/2026" })).toBeNull();
    expect(dataDoEndereco({ data: ["2026-12-10", "2026-12-11"] })).toBeNull();
    expect(dataDoEndereco({ data: "2026-12-10T07:00" })).toBeNull();
  });

  it("a partida começa à meia-noite do dia, para a pessoa conferir a hora", () => {
    expect(partidaNaData("2026-12-10")).toBe("2026-12-10T00:00");
  });
});
