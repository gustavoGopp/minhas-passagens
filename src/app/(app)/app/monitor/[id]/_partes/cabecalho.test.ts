import { describe, expect, it } from "vitest";
import { linhaDoMonitor, type EntradaDaLinha } from "@/lib/prices/lista";
import { cabecalhoDoMonitor } from "./cabecalho";

// L4 da auditoria de telas: dentro do monitor, a rota e o alvo aparecem uma vez só.
// O alvo fica na linha de detalhes ("Alvo R$ 400 · Todas as companhias · só direto").
const monitor = (mudar: Partial<EntradaDaLinha["monitor"]> = {}) => ({
  origin: "SDU",
  destination: "CGH",
  target_cents: 40000,
  margin_cents: 0,
  margin_pct: 0,
  name: null,
  kind: "weekly" as const,
  active: true,
  last_error: null,
  ...mudar,
});
const entrada = (mudar: Partial<EntradaDaLinha> = {}): EntradaDaLinha => ({
  monitor: monitor(),
  temChave: true,
  datas: 8,
  ultima: null,
  maisBarato: null,
  ...mudar,
});
const regra = "segunda até 08:00";

describe("cabeçalho do monitor por dentro", () => {
  it("sem nome: a rota é o título, a linha de baixo só tem os dias e horários", () => {
    const e = entrada();
    expect(cabecalhoDoMonitor(linhaDoMonitor(e), e.monitor, regra)).toEqual({
      subtitulo: "segunda até 08:00",
      apoio: "",
    });
  });

  it("com nome: a rota fica na linha de baixo, e o alvo não se repete", () => {
    const e = entrada({ monitor: monitor({ name: "Ponte aérea" }) });
    expect(cabecalhoDoMonitor(linhaDoMonitor(e), e.monitor, regra)).toEqual({
      subtitulo: "SDU → CGH · segunda até 08:00",
      apoio: "",
    });
  });

  it("problema: fica só o que fazer, sem repetir o alvo", () => {
    const e = entrada({ temChave: false });
    expect(cabecalhoDoMonitor(linhaDoMonitor(e), e.monitor, regra).apoio).toBe(
      "Cole a chave em Mais → Integrações.",
    );
    const nomeado = entrada({ datas: 0, monitor: monitor({ name: "Ponte aérea" }) });
    expect(cabecalhoDoMonitor(linhaDoMonitor(nomeado), nomeado.monitor, regra).apoio).toBe(
      "Nenhuma data pela frente: edite ou apague o monitor.",
    );
  });

  it("com preço: o voo mais barato continua como está", () => {
    const e = entrada({
      ultima: { preco: 23900, anterior: 26400 },
      maisBarato: { data: "2026-12-10", hora: "06:10", companhia: "G3" },
    });
    const linha = linhaDoMonitor(e);
    expect(linha.apoio.replace(/\s/g, " ")).toBe("qui 10/12 às 06:10, Gol. Caiu de R$ 264.");
    expect(cabecalhoDoMonitor(linha, e.monitor, regra).apoio).toBe(linha.apoio);
  });

  it("feriadão: os próximos feriados continuam", () => {
    const e = entrada({
      monitor: monitor({ kind: "holiday" }),
      proximos: "Próximos: Natal (25 a 27/12).",
    });
    expect(cabecalhoDoMonitor(linhaDoMonitor(e), e.monitor, regra).apoio).toBe(
      "Próximos: Natal (25 a 27/12).",
    );
  });
});
