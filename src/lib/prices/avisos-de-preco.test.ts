import { describe, expect, it } from "vitest";
import {
  evaluateAlerts,
  situacaoDoAviso,
  ultimosAvisos,
  type AvisoDeOutroMonitor,
  type HistoryPoint,
  type UltimoAviso,
} from "./alerts";
import type { Offer } from "./types";

// Tabelas aprovadas pelo dono em 17/12 (issues 117 e 118). Alvo R$ 250, margem R$ 20:
// "perto do alvo" vai até R$ 270. Mudar uma linha pede a aprovação dele.

const DATA = "2027-02-10";
const AGORA = "2027-01-22T12:00:00Z";
const monitor = { target_cents: 25000, margin_cents: 2000, margin_pct: null };

const oferta = (priceCents: number): Offer => ({
  date: DATA,
  time: "07:00",
  origin: "SDU",
  destination: "CGH",
  airline: "G3",
  flightNumber: "G3 1001",
  priceCents,
  currency: "BRL",
  transfers: 0,
  durationMin: 60,
  foundAt: null,
});

/** Uma checagem por dia, às 10h, de 01/01 em diante, com os preços dados (5 voos). */
function checagens(dias: number, precos: number[], data = DATA): HistoryPoint[] {
  return Array.from({ length: dias }, (_, i) =>
    precos.map((price_cents) => ({
      flight_date: data,
      price_cents,
      observed_at: `2027-01-${String(1 + i).padStart(2, "0")}T10:00:00Z`,
      near_holiday: false,
    })),
  ).flat();
}

const CINCO_VOOS = [32000, 38000, 44000, 50000, 56000];

function avisos(preco: number, history: HistoryPoint[], ultimo?: UltimoAviso) {
  return evaluateAlerts({
    monitor,
    best: new Map([[DATA, oferta(preco)]]),
    history,
    lastAlerted: new Map(ultimo ? [[DATA, ultimo]] : []),
    now: AGORA,
  });
}

const sinais = (preco: number, history: HistoryPoint[]) =>
  avisos(preco, history).flatMap((a) => a.signals);

describe("tabela 3: abaixo da média de 30 dias (issue 117)", () => {
  it("1. cinco voos de R$ 320 a R$ 560, iguais por 21 dias: não avisa", () => {
    expect(avisos(32000, checagens(21, CINCO_VOOS))).toEqual([]);
  });

  it("2. o menor cai para R$ 272 (−15%): avisa abaixo da média", () => {
    expect(sinais(27200, checagens(21, CINCO_VOOS))).toContain("below_avg30");
  });

  it("3. o menor cai para R$ 300 (−6%): não é abaixo da média", () => {
    expect(sinais(30000, checagens(21, CINCO_VOOS))).not.toContain("below_avg30");
  });

  it("4. menos de 10 checagens: não usa a média", () => {
    expect(sinais(30000, checagens(9, CINCO_VOOS))).not.toContain("below_avg30");
  });
});

describe("tabela 4: repetir o aviso da mesma data (issue 118)", () => {
  const avisado = (price_cents: number, noAlvo: boolean): UltimoAviso => ({
    price_cents,
    noAlvo,
    em: "2027-01-10T10:05:00Z",
  });
  /** Checagem depois do último aviso, com o menor preço da data. */
  const depois = (price_cents: number, data = DATA): HistoryPoint => ({
    flight_date: data,
    price_cents,
    observed_at: "2027-01-12T10:00:00Z",
    near_holiday: false,
  });

  it("1. avisou R$ 258 (perto), agora R$ 249 (no alvo): avisa", () => {
    expect(avisos(24900, [], avisado(25800, false))).toHaveLength(1);
  });

  it("2. avisou R$ 249, agora R$ 245: não avisa (caiu menos de R$ 10)", () => {
    expect(avisos(24500, [], avisado(24900, true))).toHaveLength(0);
  });

  it("3. avisou R$ 249, agora R$ 235: avisa", () => {
    expect(avisos(23500, [], avisado(24900, true))).toHaveLength(1);
  });

  it("4. avisou R$ 249, subiu para R$ 400 e voltou a R$ 249: avisa", () => {
    expect(avisos(24900, [depois(40000)], avisado(24900, true))).toHaveLength(1);
  });

  it("5. avisou R$ 249, subiu para R$ 262 (ainda perto) e voltou: não avisa", () => {
    expect(avisos(24900, [depois(26200)], avisado(24900, true))).toHaveLength(0);
  });

  it("6. aviso que não chegou não conta como avisado, e a tela diz Não entregue", () => {
    const naoChegou = {
      flight_date: DATA,
      price_cents: 24900,
      signals: ["at_target"],
      created_at: "2027-01-21T10:05:00Z",
      sent_at: "2027-01-21T10:30:00Z",
      channels: [],
    };
    const ultimos = ultimosAvisos([naoChegou]);
    expect(ultimos.has(DATA)).toBe(false);
    expect(avisos(24900, [], ultimos.get(DATA))).toHaveLength(1);
    expect(situacaoDoAviso(naoChegou)).toBe("Não entregue");
  });

  // Fora da tabela: proteções contra aviso repetido.
  it("a subida de outra data não conta como voltar", () => {
    expect(avisos(24900, [depois(40000, "2027-02-11")], avisado(24900, true))).toHaveLength(0);
  });

  it("subida antes do último aviso não conta como voltar", () => {
    const antes = { ...depois(40000), observed_at: "2027-01-09T10:00:00Z" };
    expect(avisos(24900, [antes], avisado(24900, true))).toHaveLength(0);
  });

  it("aviso só de histórico (acima da faixa) não se repete porque o preço segue acima", () => {
    expect(avisos(31000, [depois(33000)], avisado(31000, false))).toHaveLength(0);
  });

  it("o último aviso entregue vale; o que ainda está na fila também conta", () => {
    const base = { flight_date: DATA, signals: ["at_target"] };
    const ultimos = ultimosAvisos([
      {
        ...base,
        price_cents: 24000,
        created_at: "2027-01-21T10:05:00Z",
        sent_at: null,
        channels: [],
      },
      {
        ...base,
        price_cents: 24900,
        created_at: "2027-01-20T10:05:00Z",
        sent_at: "2027-01-20T10:30:00Z",
        channels: ["telegram"],
      },
    ]);
    expect(ultimos.get(DATA)).toEqual({
      price_cents: 24000,
      noAlvo: true,
      em: "2027-01-21T10:05:00Z",
    });
  });

  it("situação na tela: Enviado, Na fila", () => {
    expect(situacaoDoAviso({ sent_at: "2027-01-20T10:30:00Z", channels: ["push"] })).toBe(
      "Enviado",
    );
    expect(situacaoDoAviso({ sent_at: null, channels: [] })).toBe("Na fila");
  });
});

// Achados da revisão em sessão limpa do PR 166.
describe("revisão do PR 166", () => {
  it("saiu da faixa, mas o preço de agora não voltou a ela: não repete o aviso", () => {
    const ultimo = { price_cents: 24900, noAlvo: true, em: "2026-12-31T10:05:00Z" };
    // 21 checagens a R$ 400 depois do aviso; agora R$ 300 (abaixo da média, acima da faixa).
    expect(avisos(30000, checagens(21, [40000]), ultimo)).toHaveLength(0);
  });

  it("envio que ficou sem confirmação conta como avisado e a tela diz isso", () => {
    const incerto = {
      flight_date: DATA,
      price_cents: 24900,
      signals: ["at_target"],
      created_at: "2027-01-21T10:05:00Z",
      sent_at: "2027-01-21T12:00:00Z",
      channels: [],
      last_error: "envio não confirmado depois de 6 tentativas",
    };
    expect(ultimosAvisos([incerto]).get(DATA)).toEqual({
      price_cents: 24900,
      noAlvo: true,
      em: "2027-01-21T10:05:00Z",
    });
    expect(situacaoDoAviso(incerto)).toBe("Envio não confirmado");
  });
});

// Tabela 2, aprovada pelo dono em 23/12/2026 (issue 129). O outro monitor tem alvo R$ 250.
describe("dois monitores no mesmo voo", () => {
  const doOutro = (over: Partial<AvisoDeOutroMonitor> = {}): AvisoDeOutroMonitor => ({
    flight_date: DATA,
    departs_local: `${DATA}T07:00`,
    airline: "G3",
    price_cents: 24000,
    signals: ["at_target"],
    created_at: "2027-01-22T10:00:00Z",
    sent_at: null,
    channels: [],
    ...over,
  });
  const avalia = (preco: number, outros: AvisoDeOutroMonitor[], target_cents = 25000) =>
    evaluateAlerts({
      monitor: { ...monitor, target_cents },
      best: new Map([[DATA, oferta(preco)]]),
      history: [],
      lastAlerted: new Map(),
      outros,
      now: AGORA,
    });

  it("linha 2: voo a R$ 240 no alvo dos dois: o segundo monitor não avisa de novo", () => {
    expect(avalia(24000, [])).toHaveLength(1);
    expect(avalia(24000, [doOutro()])).toEqual([]);
  });

  it("linha 3: voo a R$ 280 com alvos de R$ 250 e R$ 300: só o de R$ 300 avisa", () => {
    expect(avalia(28000, [])).toEqual([]);
    expect(avalia(28000, [], 30000)).toHaveLength(1);
  });

  it("outro voo do mesmo dia (horário ou companhia) avisa", () => {
    expect(avalia(24000, [doOutro({ departs_local: `${DATA}T09:00` })])).toHaveLength(1);
    expect(avalia(24000, [doOutro({ airline: "LA" })])).toHaveLength(1);
  });

  it("perto do alvo do outro e no alvo deste: avisa", () => {
    expect(avalia(24000, [doOutro({ signals: ["near_target"] })])).toHaveLength(1);
  });

  it("aviso do outro que não chegou à pessoa não conta", () => {
    expect(avalia(24000, [doOutro({ sent_at: AGORA, last_error: "sem canal" })])).toHaveLength(1);
  });

  it("queda nova de R$ 10 depois do aviso do outro: avisa", () => {
    expect(avalia(23000, [doOutro()])).toHaveLength(1);
  });

  it("o outro avisou no alvo DELE, acima do alvo deste; agora caiu para o alvo deste: avisa", () => {
    expect(avalia(25000, [doOutro({ price_cents: 25500 })])).toHaveLength(1);
  });
});
