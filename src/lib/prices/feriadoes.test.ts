import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import {
  cobreOFeriadao,
  planoDosFeriadoes,
  proximosFeriadoes,
  sugerirFeriadoes,
  type MonitorExistente,
} from "./feriadoes";
import { PONTE_AEREA } from "./rule";

// "Monitorar todos" os feriadões (pedido do dono, cenário C17): dois monitores do
// tipo feriado prolongado, ida e volta, pelas próximas 52 semanas, conferindo a cota
// da fonte antes de criar.

const holidays = [...getHolidays(2026, { uf: "SP" }), ...getHolidays(2027, { uf: "SP" })];
const today = "2026-12-01";

const semanal = (
  dir: "rioSp" | "spRio",
  patch: Partial<MonitorExistente> = {},
): MonitorExistente => ({
  kind: "weekly",
  origin: PONTE_AEREA[dir].origin,
  destination: PONTE_AEREA[dir].destination,
  rule: PONTE_AEREA[dir].rule,
  horizon_weeks: 8,
  target_cents: 30000,
  margin_cents: 4000,
  margin_pct: null,
  airlines: ["G3", "LA"],
  allow_connections: false,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
  active: true,
  long_weekend: null,
  ...patch,
});

describe("sugerirFeriadoes", () => {
  it("sugere quando não há monitor de feriadão e há feriadão pela frente", () => {
    expect(sugerirFeriadoes({ monitors: [semanal("rioSp")], holidays, today })).toBe(true);
  });

  it("some quando já existe um monitor de feriadão, mesmo pausado", () => {
    const fer = { ...semanal("spRio"), kind: "holiday" as const, active: false };
    expect(sugerirFeriadoes({ monitors: [fer], holidays, today })).toBe(false);
  });

  it("sem feriadão nas próximas 52 semanas, não sugere", () => {
    expect(sugerirFeriadoes({ monitors: [], holidays: [], today })).toBe(false);
  });
});

describe("planoDosFeriadoes", () => {
  it("sem ponte aérea: ida SP → RJ e volta RJ → SP, R$ 250 com margem de R$ 50, fonte grátis, todo dia", () => {
    const p = planoDosFeriadoes({ monitors: [], holidays, today });
    expect(p.nota).toBeNull();
    expect(p.monitores).toEqual([
      {
        name: "Feriadões: ida SP → RJ",
        kind: "holiday",
        origin: "CGH",
        destination: "SDU",
        rule: {
          kind: "holiday",
          leg: "outbound",
          window: { from: "18:00", to: "23:59" },
          secondWindow: { from: "00:00", to: "13:00" },
        },
        horizon_weeks: 52,
        target_cents: 25000,
        margin_cents: 5000,
        margin_pct: null,
        airlines: ["AD", "G3", "LA"],
        allow_connections: false,
        max_duration_min: null,
        frequency: "daily",
        provider: "travelpayouts",
        active: true,
      },
      expect.objectContaining({
        name: "Feriadões: volta RJ → SP",
        origin: "SDU",
        destination: "CGH",
        rule: {
          kind: "holiday",
          leg: "return",
          window: { from: "12:00", to: "23:59" },
          secondWindow: { from: "00:00", to: "08:00" },
        },
      }),
    ]);
  });

  it("com ponte aérea: copia alvo, margem e companhias do monitor semanal da mesma rota", () => {
    const p = planoDosFeriadoes({
      monitors: [semanal("spRio"), semanal("rioSp", { target_cents: 27000 })],
      holidays,
      today,
    });
    expect(p.monitores[0]).toMatchObject({
      target_cents: 30000,
      margin_cents: 4000,
      airlines: ["G3", "LA"],
    });
    expect(p.monitores[1]).toMatchObject({ target_cents: 27000 });
  });

  it("fonte com cota grátis (SerpApi): passa a checar toda segunda para caber", () => {
    const p = planoDosFeriadoes({
      monitors: [semanal("spRio", { provider: "serpapi", active: false })],
      holidays,
      today,
    });
    expect(p.monitores.map((m) => [m.provider, m.frequency])).toEqual([
      ["serpapi", "weekly"],
      ["serpapi", "weekly"],
    ]);
    expect(p.nota).toBe("Checam toda segunda, para caber nas 250 consultas grátis do SerpApi.");
  });

  it("cota já gasta por outros monitores, ou fonte paga: usa a fonte grátis", () => {
    const cheia = planoDosFeriadoes({
      monitors: [semanal("spRio", { provider: "serpapi" })],
      holidays,
      today,
    });
    expect(cheia.monitores.map((m) => [m.provider, m.frequency])).toEqual([
      ["travelpayouts", "daily"],
      ["travelpayouts", "daily"],
    ]);
    expect(cheia.nota).toBe(
      "Usam a fonte grátis (Travelpayouts), para não gerar custo na sua conta do SerpApi.",
    );
    const paga = planoDosFeriadoes({
      monitors: [semanal("rioSp", { provider: "duffel", active: false })],
      holidays,
      today,
    });
    expect(paga.monitores[0].provider).toBe("travelpayouts");
    expect(paga.nota).toBe(
      "Usam a fonte grátis (Travelpayouts), para não gerar custo na sua conta da Duffel.",
    );
  });
});

describe("proximosFeriadoes", () => {
  it("os dois próximos, com nome curto e os dias", () => {
    expect(proximosFeriadoes(holidays, today)).toBe(
      "Próximos: Natal (25 a 27/12) e Confraternização Universal (01 a 03/01).",
    );
    expect(proximosFeriadoes(holidays, "2027-01-04")).toBe(
      "Próximos: Carnaval (06 a 10/02) e Sexta-feira da Paixão (26 a 28/03).",
    );
  });

  it("feriadão que passa de um mês para o outro mostra os dois meses", () => {
    expect(proximosFeriadoes(holidays, "2027-04-15", 1)).toBe(
      "Próximo: Corpus Christi (27 a 30/05).",
    );
  });

  it("sem feriadão: vazio", () => {
    expect(proximosFeriadoes([], today)).toBe("");
  });
});

describe("cobreOFeriadao", () => {
  const lw = { start: "2026-12-25", end: "2026-12-27", names: ["Natal"], bridges: [] };
  it("monitor do próprio feriadão, ou de todos os feriadões ligado", () => {
    expect(cobreOFeriadao({ ...semanal("spRio"), long_weekend: "2026-12-25" }, lw)).toBe(true);
    expect(cobreOFeriadao({ ...semanal("spRio"), kind: "holiday" }, lw)).toBe(true);
  });
  it("semanal, de outro feriadão, ou de feriadões pausado: não cobre", () => {
    expect(cobreOFeriadao(semanal("spRio"), lw)).toBe(false);
    expect(cobreOFeriadao({ ...semanal("spRio"), long_weekend: "2027-01-01" }, lw)).toBe(false);
    expect(cobreOFeriadao({ ...semanal("spRio"), kind: "holiday", active: false }, lw)).toBe(false);
  });
});
