import { describe, expect, it } from "vitest";
import { lerLinhaDoMonitor, lerRegraGravada } from "./linha";

// A linha do monitor vem do banco: a regra é JSON livre na coluna `rule`. A leitura
// confere a forma (campos e tipos) e recusa o resto com erro que cita só o id.
const linha = {
  id: "mon-1",
  user_id: "u-1",
  name: "Ponte",
  kind: "weekly",
  origin: " SDU ",
  destination: "CGH ",
  rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "08:00" }] },
  horizon_weeks: 4,
  target_cents: "45000",
  margin_cents: null,
  margin_pct: 5,
  airlines: null,
  allow_connections: false,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
  active: true,
  next_check_at: null,
  last_checked_at: null,
  last_error: null,
  created_at: "2026-11-03T10:00:00Z",
  para: null,
};

describe("lerLinhaDoMonitor", () => {
  it("lê a linha, apara os aeroportos e normaliza números e listas", () => {
    const m = lerLinhaDoMonitor(linha);
    expect(m.origin).toBe("SDU");
    expect(m.destination).toBe("CGH");
    expect(m.target_cents).toBe(45000);
    expect(m.margin_cents).toBeNull();
    expect(m.margin_pct).toBe(5);
    expect(m.airlines).toEqual([]);
    expect(m.long_weekend).toBeNull();
    expect(m.rule).toEqual(linha.rule);
  });

  it("recusa a linha lida sem a coluna que diz de quem é a busca", () => {
    const { para: _, ...semPara } = linha;
    expect(() => lerLinhaDoMonitor(semPara)).toThrow(/para/);
    expect(lerLinhaDoMonitor({ ...linha, para: "Mãe" }).para).toBe("Mãe");
  });

  it("guarda o feriadão quando a coluna vem", () => {
    expect(lerLinhaDoMonitor({ ...linha, long_weekend: "2026-11-20" }).long_weekend).toBe(
      "2026-11-20",
    );
  });

  it("recusa tipo de monitor desconhecido, citando só o id", () => {
    expect(() => lerLinhaDoMonitor({ ...linha, kind: "mensal" })).toThrow(/mon-1/);
    expect(() => lerLinhaDoMonitor({ ...linha, kind: "mensal" })).not.toThrow(/SDU|Ponte/);
  });
});

describe("lerRegraGravada", () => {
  it("lê os três tipos de regra", () => {
    const regras = [
      { kind: "weekly", slots: [{ weekday: 0, from: "18:00", to: "23:59" }] },
      {
        kind: "dates",
        ranges: [{ start: "2026-12-01", end: "2026-12-02", from: "06:00", to: "12:00" }],
      },
      { kind: "holiday", leg: "return", window: { from: "15:00", to: "22:00" } },
      {
        kind: "holiday",
        leg: "outbound",
        window: { from: "18:00", to: "23:59" },
        secondWindow: { from: "00:00", to: "13:00" },
      },
    ];
    for (const r of regras) expect(lerRegraGravada(r, "m")).toEqual(r);
  });

  it("aceita o que o formulário limitaria (confere a forma, não os limites)", () => {
    const slots = Array.from({ length: 15 }, (_, i) => ({
      weekday: i % 7,
      from: "06:00",
      to: "08:00",
    }));
    expect(lerRegraGravada({ kind: "weekly", slots }, "m")).toEqual({ kind: "weekly", slots });
  });

  it("recusa regra fora do formato, com erro que cita o id", () => {
    for (const ruim of [null, "semanal", { kind: "weekly" }, { kind: "holiday", leg: "ida" }])
      expect(() => lerRegraGravada(ruim, "mon-9")).toThrow(/mon-9/);
  });
});
