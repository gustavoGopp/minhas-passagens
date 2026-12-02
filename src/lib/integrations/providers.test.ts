import { describe, expect, it } from "vitest";
import { PROVIDER_INFO } from "./providers";

// Textos de Integrações sem jargão: a palavra é "chave" (decisão do dono em 02/12).
describe("textos de cada serviço", () => {
  it("nenhum fala em token", () => {
    for (const info of Object.values(PROVIDER_INFO)) {
      expect(`${info.name} ${info.purpose} ${info.help}`).not.toMatch(/token/i);
    }
  });
});
