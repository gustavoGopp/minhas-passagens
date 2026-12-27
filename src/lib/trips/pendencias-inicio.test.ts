import { describe, expect, it } from "vitest";
import { noInicio, type LinhaPendencia } from "./pendencias";

// Decisão do dono em 02/12: o Início mostra até 3 avisos; o resto abre com um toque, na mesma tela (26/12).
const linha = (n: number, extra: Partial<LinhaPendencia> = {}): LinhaPendencia => ({
  key: `k${n}`,
  tipo: "problema",
  texto: `Aviso ${n}`,
  acao: "Ver",
  href: "/app",
  ...extra,
});

const chaves = (l: LinhaPendencia[]) => l.map((x) => x.key);

describe("avisos no Início", () => {
  it("até 3: mostra todos", () => {
    const r = noInicio([linha(1), linha(2), linha(3)]);
    expect(chaves(r.aVista)).toEqual(["k1", "k2", "k3"]);
    expect(r.outras).toEqual([]);
  });

  it("mais de 3: os 3 primeiros, na ordem da lista, e os outros guardados", () => {
    const r = noInicio([linha(1), linha(2), linha(3), linha(4), linha(5)]);
    expect(chaves(r.aVista)).toEqual(["k1", "k2", "k3"]);
    expect(chaves(r.outras)).toEqual(["k4", "k5"]);
  });

  it("'Cheguei por outro meio' continua na linha: não há mais outra tela para ele", () => {
    const outroMeio = { qual: "trecho", flightId: "f1", rotulo: "Cheguei por outro meio" } as const;
    expect(noInicio([linha(1, { outroMeio })]).aVista[0].outroMeio).toEqual(outroMeio);
  });
});
