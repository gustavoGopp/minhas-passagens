import { describe, expect, it } from "vitest";
import { aindaVaiSair, ultimoPreco } from "./ultimo-preco";

// O preço da linha do monitor (issue 133): só de voo que ainda vai sair, e "Caiu" ou
// "Subiu" só quando mudou o preço da mesma data.

const AGORA = "2026-12-07T12:00:00Z"; // segunda, 09:00 em Brasília
const checagem = (id: string, min_price_cents: number | null = 23900) => ({ id, min_price_cents });
const preco = (check_id: string, departs_local: string, price_cents: number) => ({
  check_id,
  flight_date: departs_local.slice(0, 10),
  departs_local,
  airline: "G3",
  price_cents,
});
const ler = (
  precos: ReturnType<typeof preco>[],
  checagens = [checagem("nova"), checagem("velha", 26400)],
) => ultimoPreco({ checagens, precos, origin: "SDU", now: AGORA });

describe("aindaVaiSair", () => {
  it("compara com a hora de agora no aeroporto de saída", () => {
    expect(aindaVaiSair("2026-12-07T08:59", "SDU", AGORA)).toBe(false);
    expect(aindaVaiSair("2026-12-07T09:01", "SDU", AGORA)).toBe(true);
    expect(aindaVaiSair("2026-12-06T23:00", "SDU", AGORA)).toBe(false);
    // Em Lisboa já é meio-dia.
    expect(aindaVaiSair("2026-12-07T11:59", "LIS", AGORA)).toBe(false);
    expect(aindaVaiSair("2026-12-07T12:01", "LIS", AGORA)).toBe(true);
  });
});

describe("ultimoPreco", () => {
  it("nunca checou: nada", () => {
    expect(ler([], [])).toEqual({ ultima: null, maisBarato: null });
  });

  it("a data mais barata saiu da lista e nada mudou de preço: sem preço de antes", () => {
    const r = ler([
      preco("velha", "2026-12-06T10:00", 23900),
      preco("velha", "2026-12-13T10:00", 26400),
      preco("nova", "2026-12-13T10:00", 26400),
    ]);
    expect(r.ultima).toEqual({ preco: 26400, anterior: 26400 });
  });

  it("compara com o menor preço da mesma data na checagem anterior", () => {
    const r = ler([
      preco("velha", "2026-12-13T10:00", 19900),
      preco("velha", "2026-12-14T06:00", 31000),
      preco("velha", "2026-12-14T07:00", 28000),
      preco("nova", "2026-12-14T06:00", 25000),
      preco("nova", "2026-12-13T10:00", 29000),
    ]);
    expect(r.ultima).toEqual({ preco: 25000, anterior: 28000 });
    expect(r.maisBarato?.departs_local).toBe("2026-12-14T06:00");
  });

  it("a data não estava na checagem anterior: não diz se subiu ou caiu", () => {
    const r = ler([
      preco("velha", "2026-12-13T10:00", 19900),
      preco("nova", "2026-12-20T10:00", 22000),
    ]);
    expect(r.ultima).toEqual({ preco: 22000, anterior: null });
  });

  it("voo que já partiu não aparece", () => {
    const r = ler([
      preco("nova", "2026-12-07T08:00", 15000),
      preco("nova", "2026-12-13T10:00", 26400),
    ]);
    expect(r.ultima?.preco).toBe(26400);
    expect(ler([preco("nova", "2026-12-06T08:00", 15000)])).toEqual({
      ultima: { preco: null, anterior: null, jaPartiram: true },
      maisBarato: null,
    });
  });

  it("checagem sem preço nenhum guardado: vale o menor preço dela, sem comparar", () => {
    expect(ler([])).toEqual({ ultima: { preco: 23900, anterior: null }, maisBarato: null });
    expect(ler([], [checagem("nova", null)]).ultima).toEqual({ preco: null, anterior: null });
  });
});
