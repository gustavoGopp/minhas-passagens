import { describe, expect, it } from "vitest";
import { alvosPelaFrente } from "./no-alvo";
import { PONTE_AEREA } from "./rule";

// Tabela 2 da segunda entrega, linha 7: "Preço no alvo" no Início só de data não comprada.
const m = { id: "m1", name: "Ida", target_cents: 25000, ...PONTE_AEREA.rioSp };
const checagem = (over = {}) => ({
  id: "c2",
  monitor_id: "m1",
  checked_at: "2027-01-06T10:00:00Z",
  min_price_cents: 19900,
  ...over,
});
const preco = (flight_date: string, price_cents: number, check_id = "c2") => ({
  check_id,
  flight_date,
  price_cents,
});
const voo = {
  airline: "G3",
  origin: "SDU",
  destination: "CGH",
  departs_at: "2027-01-11T10:00:00Z",
  status: "active",
};
const alvos = (
  precos: ReturnType<typeof preco>[],
  trechos: (typeof voo)[] = [voo],
  checagens = [checagem()],
) => alvosPelaFrente({ monitores: [m], checagens, precos, trechos });

describe("preço no alvo no Início", () => {
  it("só em data já comprada: não aparece", () => {
    expect(alvos([preco("2027-01-10", 19900), preco("2027-01-18", 30000)])).toEqual([]);
  });

  it("também em outra data: aparece com o preço dela", () => {
    expect(alvos([preco("2027-01-11", 19900), preco("2027-01-18", 23000)])).toEqual([
      { id: "m1", nome: "Ida", cents: 23000 },
    ]);
  });

  it("sem voo comprado, continua como era", () => {
    expect(alvos([preco("2027-01-11", 19900)], [])).toEqual([
      { id: "m1", nome: "Ida", cents: 19900 },
    ]);
  });

  it("vale a última checagem com preço", () => {
    const antiga = checagem({ id: "c1", checked_at: "2027-01-05T10:00:00Z" });
    const nova = checagem({ min_price_cents: 40000 });
    const precos = [preco("2027-01-18", 19900, "c1"), preco("2027-01-18", 40000)];
    expect(alvos(precos, [], [antiga, nova])).toEqual([]);
  });

  it("checagem antiga, sem o preço de cada data guardado: vale o menor da checagem", () => {
    expect(alvos([])).toEqual([{ id: "m1", nome: "Ida", cents: 19900 }]);
  });

  it("monitor sem nome mostra a rota", () => {
    const [a] = alvosPelaFrente({
      monitores: [{ ...m, name: null }],
      checagens: [checagem()],
      precos: [],
      trechos: [],
    });
    expect(a.nome).toBe("SDU → CGH");
  });
});
