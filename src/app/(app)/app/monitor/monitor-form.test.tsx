import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { MonitorInput } from "@/lib/prices/schema";

// O formulário é um componente de navegador; aqui só conferimos o que ele desenha
// a partir dos valores iniciais, sem servidor.
vi.mock("./actions", () => ({ saveMonitorAction: async () => ({}) }));
const { MonitorForm } = await import("./monitor-form");

const base: MonitorInput = {
  name: "",
  kind: "weekly",
  origin: "SDU",
  destination: "CGH",
  rule: PONTE_AEREA.rioSp.rule,
  horizon_weeks: 8,
  target_cents: 25000,
  margin_cents: 5000,
  margin_pct: null,
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
  active: true,
};

const desenhar = (initial: MonitorInput) =>
  renderToString(
    <MonitorForm initial={initial} configuredProviders={["travelpayouts"]} today="2026-12-01" />,
  );

const datas = (start: string, end = start): MonitorInput => ({
  ...base,
  kind: "dates",
  rule: { kind: "dates", ranges: [{ start, end, from: "00:00", to: "23:59" }] },
});

describe("formulário de monitor", () => {
  it("mostra o dia da semana de cada data", () => {
    const html = desenhar(datas("2026-12-10", "2026-12-11"));
    expect(html).toContain("quinta, 10/12");
    expect(html).toContain("sexta, 11/12");
  });

  it("avisa quando não há data para checar", () => {
    expect(desenhar(datas("2026-11-20"))).toContain("Nenhuma data para checar");
    expect(desenhar(datas("2026-12-10"))).not.toContain("Nenhuma data para checar");
  });

  it("conta as consultas em palavras, sem jargão", () => {
    const html = desenhar(base);
    expect(html).toContain("16 datas para checar, cerca de 480 consultas por mês");
    for (const jargao of ["Horizonte", "req/", "requisi", "token"])
      expect(html).not.toContain(jargao);
  });

  it("feriadão: um horário para cada dia, com o nome do dia", () => {
    const html = desenhar({
      ...base,
      kind: "holiday",
      origin: "CGH",
      destination: "SDU",
      rule: {
        kind: "holiday",
        leg: "outbound",
        window: { from: "18:00", to: "23:59" },
        secondWindow: { from: "00:00", to: "13:00" },
      },
    });
    expect(html).toContain("Véspera");
    expect(html).toContain("1º dia");
    expect(html).toContain('value="18:00"');
    expect(html).toContain('value="13:00"');
  });

  it("feriadão antigo, de um horário só: os dois dias começam com ele", () => {
    const html = desenhar({
      ...base,
      kind: "holiday",
      rule: { kind: "holiday", leg: "return", window: { from: "15:00", to: "22:00" } },
    });
    expect(html).toContain("Último dia");
    expect(html).toContain("Dia seguinte");
    expect(html.match(/value="15:00"/g)).toHaveLength(2);
  });

  it("Mais opções recolhido, com o resumo à vista", () => {
    const html = desenhar(base);
    expect(html).toContain("Mais opções");
    expect(html).toContain("Azul, Gol e LATAM · só direto · todo dia às 7h · fonte grátis");
    expect(html).not.toMatch(/<details[^>]*open/);
  });

  it("todo campo tem 44 px de altura e letra de 16 px", () => {
    const campos = desenhar(datas("2026-12-10")).match(
      /<(input|select)(?![^>]*type="(hidden|checkbox)")[^>]*>/g,
    );
    expect(campos?.length).toBeGreaterThan(5);
    for (const c of campos ?? []) {
      expect(c).toContain("min-h-11");
      expect(c).toContain("text-base");
      expect(c).not.toContain("sm:text-sm");
    }
  });
});
