import { describe, expect, it } from "vitest";
import { onboardingSteps } from "./onboarding";

describe("Comece por aqui", () => {
  it("conta novo: nada feito, cada passo leva à tela certa", () => {
    const s = onboardingSteps({
      gmailActive: false,
      hasAnthropic: false,
      emailAlerts: false,
      homeCity: false,
      rotina: false,
    });
    expect(s.every((x) => !x.done)).toBe(true);
    expect(s.map((x) => x.href)).toEqual([
      "/app/ajustes?ver=gmail",
      "/app/ajustes?ver=chaves",
      "/app/ajustes?ver=chaves",
      "/app/ajustes?ver=voce",
      "/app/ajustes/rotina",
    ]);
  });
  it("tudo configurado: todos feitos", () => {
    const s = onboardingSteps({
      gmailActive: true,
      hasAnthropic: true,
      emailAlerts: true,
      homeCity: true,
      rotina: true,
    });
    expect(s.every((x) => x.done)).toBe(true);
  });
});
