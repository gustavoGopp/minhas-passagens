import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Contraste das cores com nome (docs/DESIGN.md), nos dois temas. Cada nome de
// src/app/globals.css tem um valor em hexadecimal no tema claro (:root) e outro no
// escuro (@media prefers-color-scheme: dark). Texto precisa de 4,5:1 sobre o fundo
// em que é usado; borda de campo e contorno de foco, de 3:1 (WCAG 2.1 AA).
// Cor nova: acrescente o nome em globals.css e os pares em que ela aparece aqui.

const css = readFileSync(path.join(import.meta.dirname, "..", "src", "app", "globals.css"), "utf8");

function bloco(inicio) {
  const i = css.indexOf(inicio);
  if (i < 0) return "";
  let nivel = 0;
  let comeco = -1;
  for (let j = i; j < css.length; j++) {
    if (css[j] === "{") {
      nivel++;
      if (comeco < 0) comeco = j + 1;
    } else if (css[j] === "}") {
      nivel--;
      if (nivel === 0) return css.slice(comeco, j);
    }
  }
  return "";
}

function nomes(texto) {
  return Object.fromEntries(
    [...texto.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [
      m[1],
      m[2].toLowerCase(),
    ]),
  );
}

// O primeiro ":root {" fora de @media é o tema claro; o de dentro do @media, o escuro.
const claro = nomes(bloco(":root {"));
const escuro = nomes(bloco("@media (prefers-color-scheme: dark)"));
const TEMAS = { claro, escuro };

function luminancia(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const TEXTO = 4.5;
const BORDA = 3;
const FUNDOS = ["background", "superficie"];

/** [frente, fundo, mínimo, temas]. Frente ou fundo pode ser um nome ou um "#hex" fixo. */
const PARES = [
  ...["foreground", "texto-forte", "texto-medio", "apagado", "marca", "erro", "sucesso"].flatMap(
    (t) => FUNDOS.map((f) => [t, f, TEXTO]),
  ),
  ...["texto-forte", "texto-medio", "apagado"].map((t) => [t, "fundo-sutil", TEXTO]),
  // O azul do céu: ação, item ativo do menu, gráficos e o fundo das viagens compradas.
  ...["background", "superficie", "ceu-fundo"].map((f) => ["ceu", f, TEXTO]),
  ...["texto-forte", "texto-medio", "apagado", "sucesso", "erro"].map((t) => [
    t,
    "ceu-fundo",
    TEXTO,
  ]),
  ["ceu-medio", "superficie", BORDA],
  ["sobre-marca", "marca", TEXTO],
  ["sobre-marca", "marca-forte", TEXTO],
  ["sobre-marca-apagado", "marca", TEXTO, ["claro"]],
  ["sobre-marca-apagado", "marcado", TEXTO, ["escuro"]],
  ["marca", "marcado", TEXTO],
  ["texto-forte", "marcado", TEXTO],
  ["sobre-sinal", "sinal", TEXTO],
  ["erro", "erro-fundo", TEXTO],
  ["erro-forte", "erro-fundo", TEXTO],
  ["sobre-marca-apagado", "sucesso-fundo", TEXTO],
  ["#ffffff", "sucesso-fundo", TEXTO, ["claro"]],
  ["superficie", "sucesso", TEXTO],
  ...FUNDOS.flatMap((f) => [
    ["linha-forte", f, BORDA],
    ["foco", f, BORDA],
  ]),
];

const valor = (tema, nome) => (nome.startsWith("#") ? nome : TEMAS[tema][nome]);

describe("contraste das cores com nome (AA)", () => {
  it("cada nome usado nos pares tem um valor em hexadecimal nos dois temas", () => {
    const faltando = [];
    for (const [frente, fundo] of PARES)
      for (const tema of Object.keys(TEMAS))
        for (const n of [frente, fundo]) if (!valor(tema, n)) faltando.push(`${n} (${tema})`);
    expect([...new Set(faltando)]).toEqual([]);
  });

  it("todo par de frente e fundo passa do mínimo nos dois temas", () => {
    const fracos = [];
    for (const [frente, fundo, minimo, temas = ["claro", "escuro"]] of PARES)
      for (const tema of temas) {
        const a = valor(tema, frente);
        const b = valor(tema, fundo);
        if (!a || !b) continue;
        const c = contraste(a, b);
        if (c < minimo)
          fracos.push(`${frente} sobre ${fundo} (${tema}): ${c.toFixed(2)}:1, mínimo ${minimo}:1`);
      }
    expect(fracos).toEqual([]);
  });

  it("a conta de contraste confere com exemplos conhecidos", () => {
    expect(contraste("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contraste("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});
