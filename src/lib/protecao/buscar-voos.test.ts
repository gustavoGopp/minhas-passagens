import { describe, expect, it, vi } from "vitest";
import { buscarProximosVoos } from "./buscar-voos";

// Linhas 12 e 13 da tabela aprovada em 24/12/2026: até 3 voos hoje; sem nenhum, os de
// amanhã. Cada dia consultado gasta uma busca do plano grátis.
const VOO = {
  airline: "AD",
  origin: "CGH",
  destination: "SDU",
  departs_at: "2027-01-14T22:00:00Z", // 19h em São Paulo
};
const AGORA = "2027-01-14T21:00:00Z"; // 18h

const oferta = (quando: string, numero = "G3 1000", price: unknown = 500) => ({
  flights: [
    {
      departure_airport: { id: "CGH", time: quando },
      arrival_airport: { id: "SDU" },
      flight_number: numero,
    },
  ],
  total_duration: 60,
  price,
});
/** `porDia`: o que o Google devolve em cada data; "erro" é resposta 500. */
function rede(
  porDia: Record<string, unknown[] | "erro">,
  conta: unknown = { total_searches_left: 100 },
) {
  const datas: string[] = [];
  const f = vi.fn(async (url: string) => {
    if (url.includes("/account.json"))
      return conta === 401 ? new Response("", { status: 401 }) : Response.json(conta);
    const data = new URL(url).searchParams.get("outbound_date")!;
    datas.push(data);
    const r = porDia[data] ?? [];
    return r === "erro"
      ? new Response("", { status: 500 })
      : Response.json({ best_flights: r, other_flights: [] });
  });
  return { f, datas };
}
const buscar = (r: ReturnType<typeof rede>) => buscarProximosVoos("chave", VOO, AGORA, r.f);

describe("próximos voos à venda", () => {
  it("há voo hoje: uma busca só, sem os que já não dá para pegar", async () => {
    const r = rede({
      "2027-01-14": [
        oferta("2027-01-14 18:30"),
        oferta("2027-01-14 21:10"),
        oferta("2027-01-14 20:00"),
      ],
    });
    const d = await buscar(r);
    expect(d).toMatchObject({ ok: true, voos: [{ time: "20:00" }, { time: "21:10" }] });
    expect(r.datas).toEqual(["2027-01-14"]);
  });
  it("nenhum à noite: os primeiros de amanhã", async () => {
    const r = rede({ "2027-01-15": [oferta("2027-01-15 06:05")] });
    expect(await buscar(r)).toMatchObject({
      ok: true,
      voos: [{ date: "2027-01-15", time: "06:05" }],
    });
    expect(r.datas).toEqual(["2027-01-14", "2027-01-15"]);
  });
  it("nenhum nos dois dias: lista vazia, sem inventar", async () => {
    expect(await buscar(rede({}))).toEqual({ ok: true, voos: [] });
  });
  it("voo cancelado com dias de antecedência: procura no dia do voo", async () => {
    const r = rede({});
    await buscarProximosVoos("chave", VOO, "2027-01-10T12:00:00Z", r.f);
    expect(r.datas).toEqual(["2027-01-14", "2027-01-15"]);
  });
  it("a consulta falhou: diz que falhou, e não que não há voo", async () => {
    const r = rede({ "2027-01-14": "erro", "2027-01-15": [oferta("2027-01-15 06:05")] });
    expect(await buscar(r)).toMatchObject({ ok: false });
    expect(r.datas).toEqual(["2027-01-14"]);
  });
  it("resposta torta é falha", async () => {
    expect(
      await buscar(rede({ "2027-01-14": [oferta("2027-01-14 20:00", "G3 1", "caro")] })),
    ).toMatchObject({ ok: false });
  });
  it("sem saldo ou com a chave recusada: não busca", async () => {
    for (const conta of [{ total_searches_left: 10 }, 401]) {
      const r = rede({ "2027-01-14": [oferta("2027-01-14 20:00")] }, conta);
      expect(await buscar(r)).toMatchObject({ ok: false });
      expect(r.datas).toEqual([]);
    }
  });
  it("saldo para uma busca só: não tenta o dia seguinte e diz que faltou", async () => {
    const r = rede({}, { total_searches_left: 11 });
    expect(await buscar(r)).toMatchObject({ ok: false, erro: expect.stringMatching(/hoje|busca/) });
    expect(r.datas).toEqual(["2027-01-14"]);
  });
});
