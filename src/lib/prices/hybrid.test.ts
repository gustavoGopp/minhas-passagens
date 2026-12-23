import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import type { UltimoAviso } from "./alerts";
import { erroDaChecagemInteira, runCheck } from "./check";
import { monthStart, serpapiAllowance, SERPAPI_MONTHLY_CAP } from "./hybrid";
import { ProviderAuthError, type PriceProvider } from "./providers";
import { PONTE_AEREA } from "./rule";
import type { MonitorConfig, Offer } from "./types";

const monitor: MonitorConfig = {
  id: "m1",
  origin: "SDU",
  destination: "CGH",
  rule: PONTE_AEREA.rioSp.rule,
  horizon_weeks: 3,
  target_cents: 40000,
  margin_cents: 5000,
  margin_pct: null,
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
  max_duration_min: 120,
  frequency: "daily",
  provider: "travelpayouts",
};
const offer = (o: Partial<Offer>): Offer => ({
  date: "2026-11-09",
  time: "06:00",
  origin: "SDU",
  destination: "CGH",
  airline: "G3",
  flightNumber: "G3 1001",
  priceCents: 45000,
  currency: "BRL",
  transfers: 0,
  durationMin: 65,
  foundAt: null,
  ...o,
});
const provider = (id: "travelpayouts" | "serpapi", offers: Offer[], seen: string[][] = []) =>
  ({
    id,
    name: id,
    validateKey: async () => ({ ok: true }),
    search: async (s) => {
      seen.push(s.dates);
      return {
        offers,
        requests: s.dates.length,
        failedDates: [],
        datesWithData: [...new Set(offers.map((o) => o.date))],
      };
    },
  }) satisfies PriceProvider;

const base = {
  monitor,
  apiKey: "x",
  originTimeZone: "America/Sao_Paulo",
  today: "2026-11-02",
  now: "2026-11-02T10:00:00Z",
  holidays: [...getHolidays(2026, { uf: "SP" })],
  history: [],
  lastAlerted: new Map<string, UltimoAviso>(),
};

describe("cota da SerpApi", () => {
  it("linha 8: o menor entre o teto do mês (240) e o saldo da conta (com folga de 10)", () => {
    expect(serpapiAllowance({ usedThisMonth: 0, searchesLeft: null })).toBe(SERPAPI_MONTHLY_CAP);
    expect(serpapiAllowance({ usedThisMonth: 230, searchesLeft: null })).toBe(10);
    expect(serpapiAllowance({ usedThisMonth: 0, searchesLeft: 15 })).toBe(5);
    expect(serpapiAllowance({ usedThisMonth: 300, searchesLeft: 250 })).toBe(0);
    expect(monthStart("2026-11-17T12:00:00.000Z")).toBe("2026-11-01T00:00:00.000Z");
  });
});

const LINK_DO_GOOGLE = "https://www.google.com/travel/flights/search?tfs=ficticio";
// Segunda-feira a mais de 60 dias de 02/11/2026, além do horizonte de 3 semanas do monitor.
const LONGE = "2027-02-01";
const alvo = (date: string) => ({ date, windows: [{ from: "00:00", to: "08:00" }] });

describe("runCheck com as buscas por data do Google", () => {
  it("linha 6: na data que ganhou busca por data, o preço, o aviso e o link são os do Google; nas outras, o Travelpayouts", async () => {
    const serpSeen: string[][] = [];
    const r = await runCheck({
      ...base,
      provider: provider("travelpayouts", [
        // Na data do Google o Travelpayouts tem um preço menor: ele sai, não se mistura.
        offer({ date: LONGE, time: "06:00", priceCents: 20000 }),
        offer({ date: "2026-11-09", time: "06:00", priceCents: 39000 }),
      ]),
      google: {
        provider: provider(
          "serpapi",
          [offer({ date: LONGE, time: "07:10", priceCents: 38000, bookingUrl: LINK_DO_GOOGLE })],
          serpSeen,
        ),
        apiKey: "k",
        targets: [alvo(LONGE)],
      },
    });
    expect(serpSeen).toEqual([[LONGE]]);
    expect(
      r.observations
        .map((o) => [o.flight_date, o.price_cents, o.provider, o.booking_url])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ["2026-11-09", 39000, "travelpayouts", null],
      [LONGE, 38000, "serpapi", LINK_DO_GOOGLE],
    ]);
    expect(r.alerts.map((a) => [a.date, a.offer.priceCents, a.offer.bookingUrl ?? null])).toEqual([
      ["2026-11-09", 39000, null],
      [LONGE, 38000, LINK_DO_GOOGLE],
    ]);
    expect(r.summary).toMatchObject({
      provider: "travelpayouts",
      min_price_cents: 38000,
      near_skipped: null,
    });
    expect(r.google).toEqual([{ date: LONGE, respondeu: true, falhou: false, menorCents: 38000 }]);
  });

  it("linha 6: os filtros do monitor valem na busca do Google (horário, companhia, direto)", async () => {
    const r = await runCheck({
      ...base,
      provider: provider("travelpayouts", []),
      google: {
        provider: provider("serpapi", [
          offer({ date: LONGE, time: "09:00", priceCents: 10000 }), // fora da janela
          offer({ date: LONGE, time: "07:00", priceCents: 11000, airline: "XX" }),
          offer({ date: LONGE, time: "07:00", priceCents: 12000, transfers: 1 }),
          offer({ date: LONGE, time: "07:30", priceCents: 30000 }),
        ]),
        apiKey: "k",
        targets: [alvo(LONGE)],
      },
    });
    expect(r.observations.map((o) => [o.flight_date, o.price_cents])).toEqual([[LONGE, 30000]]);
  });

  it("linha 6: se o Google não devolveu voo na data, ou a busca da data falhou, fica o Travelpayouts", async () => {
    const tp = provider("travelpayouts", [
      offer({ date: LONGE, time: "06:00", priceCents: 20000 }),
    ]);
    const vazio = await runCheck({
      ...base,
      provider: tp,
      google: { provider: provider("serpapi", []), apiKey: "k", targets: [alvo(LONGE)] },
    });
    expect(vazio.observations.map((o) => [o.price_cents, o.provider])).toEqual([
      [20000, "travelpayouts"],
    ]);
    expect(vazio.google).toEqual([
      { date: LONGE, respondeu: false, falhou: false, menorCents: null },
    ]);

    const falhou: PriceProvider = {
      ...provider("serpapi", []),
      search: async (s) => ({ offers: [], requests: 1, failedDates: s.dates, datesWithData: [] }),
    };
    const r = await runCheck({
      ...base,
      provider: tp,
      google: { provider: falhou, apiKey: "k", targets: [alvo(LONGE)] },
    });
    expect(r.observations.map((o) => o.provider)).toEqual(["travelpayouts"]);
    expect(r.google).toEqual([{ date: LONGE, respondeu: false, falhou: true, menorCents: null }]);
    // A falha do Google não conta como falha da checagem.
    expect(r.summary).toMatchObject({ failed: 0, requests: 6 });
  });

  it("linha 6: voo que o Google devolve com outra data não troca o preço do Travelpayouts da data pedida", async () => {
    const r = await runCheck({
      ...base,
      provider: provider("travelpayouts", [
        offer({ date: LONGE, time: "06:00", priceCents: 20000 }),
      ]),
      google: {
        // Como o provedor de verdade: a data pedida conta como "com dado" se veio oferta.
        provider: {
          ...provider("serpapi", []),
          search: async (s) => ({
            offers: [offer({ date: "2027-02-08", time: "07:00" })],
            requests: s.dates.length,
            failedDates: [],
            datesWithData: s.dates,
          }),
        },
        apiKey: "k",
        targets: [alvo(LONGE)],
      },
    });
    expect(r.observations.map((o) => [o.flight_date, o.price_cents, o.provider])).toEqual([
      [LONGE, 20000, "travelpayouts"],
    ]);
    expect(r.google).toEqual([{ date: LONGE, respondeu: false, falhou: false, menorCents: null }]);
  });

  it("linha 10: as buscas por data saem todas ao mesmo tempo (uma leva só)", async () => {
    let abertas = 0;
    let pico = 0;
    const lento: PriceProvider = {
      ...provider("serpapi", []),
      search: async (s) => {
        pico = Math.max(pico, ++abertas);
        await new Promise((ok) => setTimeout(ok, 5));
        abertas--;
        return { offers: [], requests: s.dates.length, failedDates: [], datesWithData: [] };
      },
    };
    await runCheck({
      ...base,
      provider: provider("travelpayouts", []),
      google: {
        provider: lento,
        apiKey: "k",
        targets: ["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"].map(alvo),
      },
    });
    expect(pico).toBe(4);
  });

  it("linha 7: sem datas escolhidas, nenhuma busca na SerpApi (a busca dos próximos 14 dias acabou)", async () => {
    const serpSeen: string[][] = [];
    const r = await runCheck({
      ...base,
      provider: provider("travelpayouts", [offer({})]),
      google: { provider: provider("serpapi", [], serpSeen), apiKey: "k", targets: [] },
      googleSkipped: "cota do mês",
    });
    expect(serpSeen).toEqual([]);
    expect(r.google).toEqual([]);
    expect(r.summary.near_skipped).toBe("cota do mês");
    expect(r.summary.dates_matched).toBe(1);
  });

  it("linha 10: chave da SerpApi recusada ou falha na consulta não derruba a checagem normal", async () => {
    for (const [erro, motivo] of [
      [new ProviderAuthError("x"), "chave recusada"],
      [new Error("rede"), "falha na consulta"],
    ] as const) {
      const bad: PriceProvider = {
        ...provider("serpapi", []),
        search: async () => {
          throw erro;
        },
      };
      const r = await runCheck({
        ...base,
        provider: provider("travelpayouts", [offer({})]),
        google: { provider: bad, apiKey: "k", targets: [alvo(LONGE)] },
      });
      expect(r.summary.near_skipped).toBe(motivo);
      expect(r.summary.dates_matched).toBe(1);
      expect(r.google).toEqual([{ date: LONGE, respondeu: false, falhou: true, menorCents: null }]);
    }
  });
});

describe("erro da checagem inteira (issue 131)", () => {
  const erro = (failed: number, requests: number, respondeu?: boolean) =>
    erroDaChecagemInteira({
      summary: { failed, requests } as Parameters<typeof erroDaChecagemInteira>[0]["summary"],
      google:
        respondeu === undefined
          ? null
          : [{ date: LONGE, respondeu, falhou: !respondeu, menorCents: null }],
    });

  it("só há erro quando a fonte falhou em tudo e o Google também não respondeu", () => {
    expect(erro(3, 3)).toBe("Todas as consultas falharam.");
    expect(erro(3, 3, false)).toBe("Todas as consultas falharam.");
    expect(erro(3, 3, true)).toBeNull();
    expect(erro(1, 3)).toBeNull();
    expect(erro(0, 0)).toBeNull();
  });
});
