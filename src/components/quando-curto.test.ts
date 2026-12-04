import { describe, expect, it } from "vitest";
import { quandoCurto } from "./quando-curto";

// L2 da auditoria de telas: o check-in usa "sex 04/12", como a linha de viagem, e não
// "sex., 04/12". Horário local do fuso dado.
describe("quando, no formato curto das telas", () => {
  const agora = "2026-12-01T12:00:00Z";

  it("mesmo ano: dia da semana, dia/mês e hora", () => {
    expect(quandoCurto("2026-12-04T22:00:00Z", "America/Sao_Paulo", agora)).toBe(
      "sex 04/12 às 19:00",
    );
  });

  it("perto da meia-noite vale o dia local", () => {
    expect(quandoCurto("2026-12-05T02:30:00Z", "America/Sao_Paulo", agora)).toBe(
      "sex 04/12 às 23:30",
    );
  });

  it("outro fuso", () => {
    expect(quandoCurto("2026-12-04T22:00:00Z", "Europe/Lisbon", agora)).toBe("sex 04/12 às 22:00");
  });

  it("outro ano: o ano aparece", () => {
    expect(quandoCurto("2027-01-08T12:00:00Z", "America/Sao_Paulo", agora)).toBe(
      "sex 08/01/2027 às 09:00",
    );
  });

  it("sábado, com acento", () => {
    expect(quandoCurto("2026-12-05T15:00:00Z", "America/Sao_Paulo", agora)).toBe(
      "sáb 05/12 às 12:00",
    );
  });
});
