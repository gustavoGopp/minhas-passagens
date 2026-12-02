import { describe, expect, it } from "vitest";
import { noInicio, type LinhaPendencia } from "./pendencias";

// Decisão do dono em 02/12: o Início mostra até 3 avisos; o resto fica numa tela própria.
const linha = (n: number, extra: Partial<LinhaPendencia> = {}): LinhaPendencia => ({
  key: `k${n}`,
  tipo: "problema",
  texto: `Aviso ${n}`,
  acao: "Ver",
  href: "/app",
  ...extra,
});

describe("avisos no Início", () => {
  it("até 3: mostra todos, sem link para o resto", () => {
    const r = noInicio([linha(1), linha(2), linha(3)]);
    expect(r.linhas.map((l) => l.key)).toEqual(["k1", "k2", "k3"]);
    expect(r.verTodos).toBeNull();
  });

  it("mais de 3: os 3 primeiros, na ordem da lista, e o link diz quantos faltam", () => {
    const r = noInicio([linha(1), linha(2), linha(3), linha(4), linha(5)]);
    expect(r.linhas.map((l) => l.key)).toEqual(["k1", "k2", "k3"]);
    expect(r.verTodos).toBe("Ver os outros 2 avisos");
    expect(noInicio([linha(1), linha(2), linha(3), linha(4)]).verTodos).toBe("Ver o outro aviso");
  });

  it("'Cheguei por outro meio' não aparece no Início", () => {
    const r = noInicio([
      linha(1, { outroMeio: { qual: "trecho", flightId: "f1", rotulo: "Cheguei por outro meio" } }),
    ]);
    expect(r.linhas[0].outroMeio).toBeUndefined();
  });

  it("sem avisos", () => {
    expect(noInicio([])).toEqual({ linhas: [], verTodos: null });
  });
});
