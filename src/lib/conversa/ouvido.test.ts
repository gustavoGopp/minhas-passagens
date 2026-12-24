import { describe, expect, it } from "vitest";
import { juntarOuvido } from "./ouvido";

describe("o que o navegador ouviu", () => {
  it.each([
    [["Não viajo", " na semana do dia 14"], "Não viajo na semana do dia 14"],
    [["Não viajo", "na semana do dia 14"], "Não viajo na semana do dia 14"],
    // Android: cada trecho repete tudo o que veio antes.
    [["Não", "Não viajo", "Não viajo dia 14"], "Não viajo dia 14"],
    [["não viajo", "Não viajo dia 14"], "Não viajo dia 14"],
    [["Não viajo dia 14", "Não viajo dia 14"], "Não viajo dia 14"],
    // Começo parecido não é repetição: "dia 1" e "dia 14" são palavras diferentes.
    [["dia 1", "dia 14"], "dia 1 dia 14"],
    [["", " "], ""],
  ])("%j → %s", (trechos, texto) => {
    expect(juntarOuvido(trechos)).toBe(texto);
  });
});
