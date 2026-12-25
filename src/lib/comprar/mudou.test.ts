import { expect, it } from "vitest";
import { precoMudou } from "./mudou";

// Regra 12 ("Preço mudou"), aprovada pelo dono em 24/12/2026: era R$ 240, agora R$ 275.
const dito = (visto: number, agora: number) => precoMudou(visto, agora).replaceAll("\u00a0", " ");
it("diz o preço de antes quando mudou", () => {
  expect(dito(24000, 27500)).toBe("Subiu: era R$ 240 quando o app viu.");
  expect(dito(24000, 23000)).toBe("Caiu: era R$ 240 quando o app viu.");
  expect(dito(24000, 24000)).toBe("O mesmo preço que o app viu.");
  // O app arredonda os centavos de fontes diferentes: menos de R$ 1 não é mudança.
  expect(dito(24000, 24050)).toBe("O mesmo preço que o app viu.");
});
