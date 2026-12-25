import { defineConfig } from "vitest/config";
import path from "node:path";

// P28: só os testes das regras de valores, datas, feriados, alertas e importação, para a rodada de
// mutação não rodar a suíte inteira a cada defeito plantado. Mesmo ambiente do
// vitest.config.mts (UTC e o atalho @/).
export default defineConfig({
  test: {
    environment: "node",
    include: [
      "src/lib/trips/**/*.test.ts",
      "src/lib/holidays/**/*.test.ts",
      "src/lib/mail/**/*.test.ts",
      // As folgas por cidade (holidays/index.ts) são conferidas pelas semanas.
      "src/lib/semanas/feriados.test.ts",
    ],
    // Os sorteios da importação levam segundos por defeito plantado: ficam fora daqui para a
    // rodada caber no tempo, e continuam no `npm test`.
    exclude: ["src/lib/mail/*.propriedade.test.ts"],
    env: { TZ: "UTC" },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
});
