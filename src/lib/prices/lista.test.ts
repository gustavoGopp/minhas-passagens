import { describe, expect, it } from "vitest";
import { linhaDoMonitor, reaisCurtos, type EntradaDaLinha } from "./lista";

// Linha de cada monitor na tela Preços: nome, situação com palavra (o ícone vem
// do tipo) e uma linha de apoio. "Preço no alvo" é dito em palavras.

const monitor: EntradaDaLinha["monitor"] = {
  name: "Ponte aérea RJ → SP",
  kind: "weekly",
  origin: "SDU",
  destination: "CGH",
  active: true,
  target_cents: 25000,
  margin_cents: 5000,
  margin_pct: null,
  last_error: null,
};

const entrada = (patch: Partial<EntradaDaLinha> = {}): EntradaDaLinha => ({
  monitor,
  temChave: true,
  datas: 16,
  ultima: { preco: 23900, anterior: 26400 },
  maisBarato: { data: "2026-12-07", hora: "06:10", companhia: "G3" },
  ...patch,
});

describe("reaisCurtos", () => {
  it("sem centavos quando o valor é redondo", () => {
    expect(reaisCurtos(23900)).toBe("R$ 239");
    expect(reaisCurtos(125000)).toBe("R$ 1.250");
    expect(reaisCurtos(23950)).toBe("R$ 239,50");
  });
});

describe("linhaDoMonitor", () => {
  it("no alvo: diz em palavras, com o preço grande, o voo e quanto caiu", () => {
    expect(linhaDoMonitor(entrada())).toEqual({
      titulo: "Ponte aérea RJ → SP",
      estado: { tipo: "alvo", palavra: "No alvo", resto: "de R$ 250" },
      preco: "R$ 239",
      apoio: "seg 07/12 às 06:10, Gol. Caiu de R$ 264.",
    });
  });

  it("perto do alvo (dentro da margem) e acima do alvo", () => {
    const perto = linhaDoMonitor(entrada({ ultima: { preco: 27000, anterior: 26400 } }));
    expect(perto.estado).toEqual({ tipo: "perto", palavra: "Perto do alvo", resto: "de R$ 250" });
    expect(perto.apoio).toBe("seg 07/12 às 06:10, Gol. Subiu de R$ 264.");
    const acima = linhaDoMonitor(entrada({ ultima: { preco: 31000, anterior: 31000 } }));
    expect(acima.estado.palavra).toBe("Acima do alvo");
    expect(acima.apoio).toBe("seg 07/12 às 06:10, Gol.");
  });

  it("diz quando só a fonte grátis viu o preço (dono, 28/12/2026)", () => {
    const apoio = (confirmado: boolean) =>
      linhaDoMonitor(
        entrada({
          maisBarato: { data: "2026-12-07", hora: "06:10", companhia: "G3", confirmado },
        }),
      ).apoio;
    expect(apoio(false)).toBe(
      "seg 07/12 às 06:10, Gol. Caiu de R$\u00a0264. Não confirmado no Google.",
    );
    expect(apoio(true)).not.toContain("Google");
  });

  it("sem checagem: sem preço, com a rota e o alvo embaixo", () => {
    const l = linhaDoMonitor(entrada({ ultima: null, maisBarato: null }));
    expect(l.estado).toEqual({ tipo: "sem-checagem", palavra: "Sem checagem ainda", resto: "" });
    expect(l.preco).toBeNull();
    expect(l.apoio).toBe("SDU → CGH · alvo R$ 250");
  });

  it("sem nome: o título é a rota e o apoio fica só com o alvo", () => {
    const l = linhaDoMonitor(
      entrada({ monitor: { ...monitor, name: null }, ultima: null, maisBarato: null }),
    );
    expect(l.titulo).toBe("SDU → CGH");
    expect(l.apoio).toBe("Alvo R$ 250");
  });

  it("checagem sem preço nas janelas", () => {
    const l = linhaDoMonitor(
      entrada({ ultima: { preco: null, anterior: null }, maisBarato: null }),
    );
    expect(l.estado.palavra).toBe("Sem preço na última checagem");
    expect(l.preco).toBeNull();
  });

  it("os voos com preço já partiram: não diz que faltou preço", () => {
    const l = linhaDoMonitor(
      entrada({ ultima: { preco: null, anterior: null, jaPartiram: true }, maisBarato: null }),
    );
    expect(l.estado.palavra).toBe("Os voos com preço já partiram");
    expect(l.preco).toBeNull();
  });

  it("pausado vem antes de tudo, sem preço", () => {
    const l = linhaDoMonitor(entrada({ monitor: { ...monitor, active: false }, temChave: false }));
    expect(l.estado).toEqual({ tipo: "pausado", palavra: "Pausado", resto: "" });
    expect(l.preco).toBeNull();
  });

  it("datas que já passaram: diz isso mesmo pausado, com o que fazer", () => {
    const l = linhaDoMonitor(
      entrada({ monitor: { ...monitor, active: false }, datas: 0, jaPassou: true }),
    );
    expect(l.estado.palavra).toBe("As datas já passaram");
    expect(l.preco).toBeNull();
    expect(l.apoio).toBe("SDU → CGH · alvo R$\u00a0250. Escolha outras datas ou apague o monitor.");
  });

  it("falta a chave da fonte: diz onde colar", () => {
    const l = linhaDoMonitor(entrada({ temChave: false }));
    expect(l.estado.tipo).toBe("sem-chave");
    expect(l.estado.palavra).toBe("Falta a chave da fonte de preços");
    expect(l.apoio).toBe("SDU → CGH · alvo R$\u00a0250. Cole a chave em Ajustes → Chaves.");
  });

  it("última checagem falhou: mostra o motivo", () => {
    const l = linhaDoMonitor(
      entrada({ monitor: { ...monitor, last_error: "Fonte fora do ar (503)" } }),
    );
    expect(l.estado).toEqual({ tipo: "falhou", palavra: "A última checagem falhou", resto: "" });
    expect(l.apoio).toBe("SDU → CGH · alvo R$\u00a0250. Fonte fora do ar (503)");
  });

  it("sem datas para checar", () => {
    const l = linhaDoMonitor(entrada({ datas: 0 }));
    expect(l.estado.palavra).toBe("Sem datas para checar");
    expect(l.apoio).toBe(
      "SDU → CGH · alvo R$\u00a0250. Nenhuma data pela frente: edite ou apague o monitor.",
    );
  });

  it("feriadão sem checagem: o apoio diz os próximos feriadões", () => {
    const l = linhaDoMonitor(
      entrada({
        monitor: { ...monitor, kind: "holiday", name: "Feriadões: ida SP → RJ" },
        ultima: null,
        maisBarato: null,
        proximos: "Próximos: Natal (25 a 27/12) e Confraternização Universal (01 a 03/01).",
      }),
    );
    expect(l.apoio).toBe("Próximos: Natal (25 a 27/12) e Confraternização Universal (01 a 03/01).");
  });
});
