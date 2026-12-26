import { describe, expect, it } from "vitest";
import { avaliarOfertas, type Contexto } from "./check";
import type { HistoryPoint, UltimoAviso } from "./alerts";
import type { MonitorConfig, Offer } from "./types";

// Pedido do dono em 26/12/2026: "fico recebendo muito e-mail das passagens que não estão no
// preço, então eu não preciso saber disso". Alvo R$ 250, margem R$ 10: avisa até R$ 260.
// Os preços são de e-mails que ele recebeu em dezembro.

const DATA = "2027-02-28";
const AGORA = "2027-01-22T12:00:00Z";

const monitor: MonitorConfig = {
  id: "m1",
  origin: "SDU",
  destination: "CGH",
  rule: { kind: "dates", ranges: [{ start: DATA, end: DATA, from: "12:00", to: "23:59" }] },
  horizon_weeks: 8,
  target_cents: 25000,
  margin_cents: 1000,
  margin_pct: null,
  airlines: [],
  allow_connections: false,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
};

/** 20 dias a R$ 600: qualquer preço de até R$ 540 fica abaixo da média e é o menor já visto. */
const CARO: HistoryPoint[] = Array.from({ length: 20 }, (_, i) => ({
  flight_date: DATA,
  price_cents: 60000,
  observed_at: `2027-01-${String(1 + i).padStart(2, "0")}T10:00:00Z`,
  near_holiday: false,
}));

function avaliar(reais: number, m: Partial<MonitorConfig> = {}, ultimo?: UltimoAviso) {
  const oferta: Offer = {
    date: DATA,
    time: "13:30",
    origin: "SDU",
    destination: "CGH",
    airline: "G3",
    flightNumber: "G3 1023",
    priceCents: reais * 100,
    currency: "BRL",
    transfers: 0,
    durationMin: 60,
    foundAt: null,
  };
  const ctx: Contexto = {
    history: CARO,
    lastAlerted: new Map(ultimo ? [[DATA, ultimo]] : []),
    holidays: [],
    now: AGORA,
  };
  const alvo = { date: DATA, windows: [{ from: "12:00", to: "23:59" }] };
  return avaliarOfertas({ ...monitor, ...m }, [alvo], [oferta], ctx, () => "travelpayouts");
}

describe("aviso de preço só dentro do teto do monitor", () => {
  it.each([353, 437, 273, 261])("R$ %i, abaixo da média mas acima do teto: não avisa", (reais) => {
    expect(avaliar(reais).alerts).toEqual([]);
  });

  it("o preço acima do teto continua gravado, para a tela e o histórico", () => {
    expect(avaliar(353).observations.map((o) => o.price_cents)).toEqual([35300]);
  });

  it.each([
    [260, "near_target"],
    [250, "at_target"],
    [226, "at_target"],
  ])("R$ %i, dentro do teto: avisa", (reais, sinal) => {
    expect(avaliar(reais).alerts.map((a) => a.signals[0])).toEqual([sinal]);
  });

  it("sem margem, o teto é o próprio alvo", () => {
    expect(avaliar(251, { margin_cents: null }).alerts).toEqual([]);
    expect(avaliar(250, { margin_cents: null }).alerts).toHaveLength(1);
  });

  it("aviso antigo acima do teto não cala o primeiro preço dentro dele", () => {
    const antigo = { price_cents: 26400, noAlvo: false, em: "2027-01-20T10:05:00Z" };
    expect(avaliar(258, {}, antigo).alerts).toHaveLength(1);
  });

  it("já avisado dentro do teto, sem queda nova: não repete", () => {
    const antigo = { price_cents: 26000, noAlvo: false, em: "2027-01-20T10:05:00Z" };
    expect(avaliar(258, {}, antigo).alerts).toEqual([]);
  });
});
