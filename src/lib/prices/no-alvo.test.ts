import { describe, expect, it } from "vitest";
import type { HolidayEvent } from "@/lib/holidays/types";
import { alvosPelaFrente } from "./no-alvo";
import { PONTE_AEREA } from "./rule";

const AGORA = "2027-01-06T12:00:00Z";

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
  departs_local: `${flight_date}T07:00`,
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
) =>
  alvosPelaFrente({
    monitores: [m],
    checagens,
    precos,
    trechos,
    holidays: [],
    now: AGORA,
  });

describe("preço no alvo no Início", () => {
  it("só em data já comprada: não aparece", () => {
    expect(alvos([preco("2027-01-10", 19900), preco("2027-01-18", 30000)])).toEqual([]);
  });

  it("também em outra data: aparece com o preço dela", () => {
    expect(alvos([preco("2027-01-11", 19900), preco("2027-01-18", 23000)])).toEqual([
      { id: "m1", nome: "Ida", cents: 23000 },
    ]);
  });

  it("só em voo que já partiu: não aparece (issue 133)", () => {
    expect(alvos([preco("2027-01-04", 19900), preco("2027-01-18", 30000)], [])).toEqual([]);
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

  it("feriadão: a véspera comprada resolve o 1º dia, mesmo se só ele teve preço", () => {
    const feriadao = {
      ...m,
      rule: {
        kind: "holiday" as const,
        leg: "outbound" as const,
        window: { from: "00:00", to: "23:59" },
      },
    };
    const paixao = {
      date: "2027-03-26",
      endDate: "2027-03-26",
      name: "Sexta-feira Santa",
      kind: "public",
      source: "br_national",
    } as unknown as HolidayEvent;
    const com = (trechos: (typeof voo)[]) =>
      alvosPelaFrente({
        monitores: [feriadao],
        checagens: [checagem()],
        precos: [preco("2027-03-26", 19900)],
        trechos,
        holidays: [paixao],
        now: AGORA,
      });
    expect(com([])).toHaveLength(1);
    expect(com([{ ...voo, departs_at: "2027-03-25T22:00:00Z" }])).toEqual([]);
  });

  it("monitor sem nome mostra a rota", () => {
    const [a] = alvosPelaFrente({
      monitores: [{ ...m, name: null }],
      checagens: [checagem()],
      precos: [],
      trechos: [],
      holidays: [],
      now: AGORA,
    });
    expect(a.nome).toBe("SDU → CGH");
  });

  it("dia de 'Não viajo' não aparece em monitor nenhum (exemplo 4 de 26/12, no lugar da linha 9 de 24/12)", () => {
    const precos = [preco("2027-01-17", 19900), preco("2027-01-25", 30000)];
    const base = { checagens: [checagem()], precos, trechos: [], holidays: [], now: AGORA };
    const semCobranca = () => new Set(["2027-01-17", "2027-01-18"]);
    expect(alvosPelaFrente({ ...base, monitores: [m], semCobranca })).toEqual([]);
    const rule = { kind: "dates" as const, ranges: [] };
    expect(alvosPelaFrente({ ...base, monitores: [{ ...m, rule }], semCobranca })).toEqual([]);
  });
});
