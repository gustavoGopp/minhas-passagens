import { defineConfig } from "vitest/config";
import path from "node:path";

// P28: só os testes das regras de valores, datas e feriados, para a rodada de
// mutação não rodar a suíte inteira a cada defeito plantado. Mesmo ambiente do
// vitest.config.mts (UTC e o atalho @/).
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/lib/trips/**/*.test.ts", "src/lib/holidays/**/*.test.ts"],
    env: { TZ: "UTC" },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
});
