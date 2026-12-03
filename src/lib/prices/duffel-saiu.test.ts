import { describe, expect, it } from "vitest";
import { PROVIDER_INFO } from "@/lib/integrations/providers";
import { monitorInputSchema } from "./schema";
import { PROVIDER_QUOTA } from "./schedule";
import { PRICE_PROVIDERS } from "./types";

// PR 6 do plano de 02/12 (M7). O diagnóstico de produção de 03/12 (provedores.sql)
// mostrou zero chaves da Duffel e zero monitores usando a Duffel: pela decisão do
// dono, a Duffel (cobra por busca, sem teto) sai do app.
describe("a Duffel saiu do app", () => {
  const monitor = {
    name: "",
    kind: "weekly",
    origin: "SDU",
    destination: "CGH",
    rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "08:00" }] },
    horizon_weeks: 8,
    target_cents: 40000,
    margin_cents: 5000,
    margin_pct: null,
    airlines: ["G3"],
    allow_connections: false,
    max_duration_min: null,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
  };

  it("as fontes de preço são só Travelpayouts e SerpApi", () => {
    expect([...PRICE_PROVIDERS]).toEqual(["travelpayouts", "serpapi"]);
    expect(Object.keys(PROVIDER_QUOTA).sort()).toEqual(["serpapi", "travelpayouts"]);
  });

  it("o formulário do monitor recusa a Duffel", () => {
    expect(monitorInputSchema.safeParse(monitor).success).toBe(true);
    expect(monitorInputSchema.safeParse({ ...monitor, provider: "duffel" }).success).toBe(false);
  });

  it("a tela de integrações não oferece mais a chave da Duffel", () => {
    expect(Object.keys(PROVIDER_INFO)).not.toContain("duffel");
  });
});
