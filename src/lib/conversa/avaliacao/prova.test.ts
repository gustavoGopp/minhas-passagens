import { existsSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { darNota } from "./corretor";
import { FRASES } from "./frases";
import { resultadoSchema } from "./resultado";

vi.mock("server-only", () => ({}));
const { impressaoDaProva } = await import("./impressao");

// O agente só vai ao ar se passou na prova com a IA de verdade (combinado com o dono em
// 25/12/2026). Mudou as instruções, as ferramentas, o modelo ou as frases: é preciso rodar de
// novo, com a etiqueta "avaliar-conversa" no PR (workflow avaliacao-conversa.yml).
it("a prova com a IA de verdade foi feita com estas instruções e passou", () => {
  const arquivo = "tests/avaliacao-conversa/resultado.json";
  expect(existsSync(arquivo), "falta rodar a prova da conversa").toBe(true);
  const r = resultadoSchema.parse(JSON.parse(readFileSync(arquivo, "utf8")));
  expect(r.impressao, "as instruções mudaram depois da prova: rode de novo").toBe(
    impressaoDaProva(),
  );
  const placar = darNota(FRASES, r.detalhe, 3);
  expect(placar).toMatchObject({ aprovada: true });
  expect(r.placar).toEqual(placar);
});
