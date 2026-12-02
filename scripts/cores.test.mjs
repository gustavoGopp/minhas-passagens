import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// P32: cor nova usa as variáveis com nome de src/app/globals.css (docs/DESIGN.md),
// que já mudam com o tema. Par "claro dark:escuro" escrito à mão só nas exceções
// abaixo: pares raros e cores com transparência (ex.: bg-amber-950/40), que a
// variável não reproduz igual. Catraca: o número de cada arquivo pode só diminuir.
export const DARK_PERMITIDOS = {};

const raiz = path.join(import.meta.dirname, "..");

/** Arquivos .tsx de src/, fora os de teste. */
function telas() {
  const arquivos = [];
  const visitar = (pasta) => {
    for (const e of readdirSync(pasta, { withFileTypes: true })) {
      const p = path.join(pasta, e.name);
      if (e.isDirectory()) visitar(p);
      else if (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) arquivos.push(p);
    }
  };
  visitar(path.join(raiz, "src"));
  return arquivos;
}

/** Quantas vezes o padrão aparece em cada arquivo (só os que têm). */
function contar(padrao) {
  const contagem = {};
  for (const p of telas()) {
    const n = (readFileSync(p, "utf8").match(padrao) ?? []).length;
    if (n) contagem[path.relative(raiz, p)] = n;
  }
  return contagem;
}

describe("cores com nome (P32)", () => {
  it("classe dark: só nas exceções contadas; para cor nova, use as variáveis de docs/DESIGN.md", () => {
    expect(contar(/\bdark:/g)).toEqual(DARK_PERMITIDOS);
  });

  it("sem âmbar (família alerta e amber): na A3 o amarelo é só o sinal do que tem prazo", () => {
    expect(
      contar(
        /\b(?:bg|text|border|fill|stroke|ring|outline|decoration|from|via|to)-(?:alerta|amber)\b/g,
      ),
    ).toEqual({});
  });
});
