import { existsSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { cenario } from "./cenario";
import { corrigir, darNota } from "./corretor";
import { FRASES } from "./frases";
import { iaEnsaiada } from "./ia-ensaiada";
import { resultadoSchema } from "./resultado";

vi.mock("server-only", () => ({}));
const { impressaoDaProva } = await import("./impressao");
const { responder } = await import("../agente");

// O agente só vai ao ar se passou na prova com a IA de verdade (combinado com o dono em
// 25/12/2026). Mudou as instruções, as ferramentas, o modelo ou as frases: é preciso rodar de
// novo, com a etiqueta "avaliar-conversa" no PR (workflow avaliacao-conversa.yml). Mudou só o
// código em volta: as respostas gravadas passam por ele de novo, e a nota sai daqui.
it("a prova com a IA de verdade foi feita com estas instruções e passou", async () => {
  const arquivo = "tests/avaliacao-conversa/resultado.json";
  expect(existsSync(arquivo), "falta rodar a prova da conversa").toBe(true);
  const r = resultadoSchema.parse(JSON.parse(readFileSync(arquivo, "utf8")));
  expect(r.impressao, "as instruções mudaram depois da prova: rode de novo").toBe(
    impressaoDaProva(),
  );
  const c = cenario();
  const repetidas = await Promise.all(
    r.detalhe.map(async ({ frase, vez, gravadas }) => {
      const f = FRASES.find((x) => x.id === frase)!;
      const { cliente } = iaEnsaiada(...gravadas.map((gravada) => ({ gravada })));
      const falado = { frase: f.frase, conversa: f.conversa ?? [], antes: f.antes };
      return corrigir(f, vez, await responder("", falado, c, cliente));
    }),
  );
  expect(darNota(FRASES, repetidas, 3)).toMatchObject({ aprovada: true });
});
