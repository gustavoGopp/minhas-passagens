// P28: piloto de teste de mutação. Critério e resultado em docs/piloto-mutacao.md.
// Rodar: npm run mutacao. Na CI, só a rotina semanal (.github/workflows/mutacao.yml).
/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: { configFile: "vitest.mutacao.config.mts" },
  mutate: [
    "src/lib/trips/money.ts",
    "src/lib/trips/time.ts",
    "src/lib/holidays/brazil.ts",
    "src/lib/holidays/easter.ts",
    "src/lib/holidays/hebrew.ts",
    "src/lib/holidays/index.ts",
    "src/lib/holidays/dates.ts",
    "src/lib/trips/rules.ts",
    "src/lib/trips/reports.ts",
    "src/lib/trips/checkin.ts",
    "src/lib/mail/dedupe.ts",
    "src/lib/mail/prefilter.ts",
  ],
  coverageAnalysis: "perTest",
  // Nota medida em 25/12/2026: 90%. Abaixo de 85%, a rodada semanal falha e avisa.
  thresholds: { high: 90, low: 85, break: 85 },
  reporters: ["clear-text", "progress", "json"],
  jsonReporter: { fileName: ".stryker-tmp/relatorio.json" },
  tempDirName: ".stryker-tmp",
  concurrency: 4,
  timeoutMS: 20_000,
};
