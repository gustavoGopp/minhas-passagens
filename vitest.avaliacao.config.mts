import { defineConfig } from "vitest/config";
import path from "node:path";

// Rodadas de verdade, da extração (P24) e da conversa: chamam a API da Anthropic com a
// chave da avaliação. Só os workflows avaliacao-extracao.yml e avaliacao-conversa.yml
// rodam isto, um arquivo cada; o `npm test` comum nunca inclui estes arquivos.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/lib/*/avaliacao/rodar.avaliacao.ts"],
    env: { TZ: "UTC" },
    testTimeout: 25 * 60_000,
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
});
