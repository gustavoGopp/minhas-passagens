import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// P32: cor nova usa as variáveis com nome de src/app/globals.css (docs/DESIGN.md),
// que já mudam com o tema. Par "claro dark:escuro" escrito à mão só nas exceções
// abaixo: pares raros e cores com transparência (ex.: bg-amber-950/40), que a
// variável não reproduz igual. Catraca: o número de cada arquivo pode só diminuir.
export const DARK_PERMITIDOS = {
  "src/app/(app)/app/calendario/page.tsx": 4,
  "src/app/(app)/app/conta/page.tsx": 1,
  "src/app/(app)/app/loading.tsx": 1,
  "src/app/(app)/app/monitor/[id]/page.tsx": 5,
  "src/app/(app)/app/monitor/page.tsx": 1,
  "src/app/(app)/app/monitor/piloto/pilot-runner.tsx": 4,
  "src/app/(app)/app/page.tsx": 10,
  "src/app/(app)/app/passagens/booking-form.tsx": 2,
  "src/app/(app)/app/passagens/nova/new-booking-flow.tsx": 2,
  "src/app/(app)/app/passagens/onibus/lista-form.tsx": 1,
  "src/app/(app)/app/passagens/onibus/page.tsx": 1,
  "src/components/app-nav.tsx": 4,
  "src/components/long-weekends.tsx": 1,
  "src/components/price-chart.tsx": 5,
  "src/components/ui.tsx": 8,
};

const raiz = path.join(import.meta.dirname, "..");

function contarDark() {
  const contagem = {};
  const visitar = (pasta) => {
    for (const e of readdirSync(pasta, { withFileTypes: true })) {
      const p = path.join(pasta, e.name);
      if (e.isDirectory()) visitar(p);
      else if (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) {
        const n = (readFileSync(p, "utf8").match(/\bdark:/g) ?? []).length;
        if (n) contagem[path.relative(raiz, p)] = n;
      }
    }
  };
  visitar(path.join(raiz, "src"));
  return contagem;
}

describe("cores com nome (P32)", () => {
  it("classe dark: só nas exceções contadas; para cor nova, use as variáveis de docs/DESIGN.md", () => {
    expect(contarDark()).toEqual(DARK_PERMITIDOS);
  });
});
