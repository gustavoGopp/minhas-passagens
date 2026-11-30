import { describe, expect, it } from "vitest";
import { donoConfigurado } from "./dono";

// Quem é o dono da instância (quem recebe os alertas do vigia). Pedido do dono em
// 30/11: por configuração (DONO_EMAIL na Vercel), não por ser a conta mais antiga.
describe("donoConfigurado", () => {
  it("sem a variável, vale a regra antiga (conta mais antiga)", () => {
    expect(donoConfigurado(undefined)).toEqual({ tipo: "nenhum" });
    expect(donoConfigurado("   ")).toEqual({ tipo: "nenhum" });
  });

  it("e-mail válido é aparado e posto em minúsculas", () => {
    expect(donoConfigurado("  Dono@Exemplo.COM ")).toEqual({
      tipo: "email",
      email: "dono@exemplo.com",
    });
  });

  it("valor que não é e-mail é recusado, nunca trocado por outra conta", () => {
    for (const ruim of ["dono", "dono@", "@exemplo.com", "dono exemplo@x.com", "a@b.com,c@d.com"])
      expect(donoConfigurado(ruim), ruim).toEqual({ tipo: "invalido" });
  });
});
