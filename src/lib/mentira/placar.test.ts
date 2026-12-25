import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { rotinaDe, type Rotina } from "@/lib/semanas/semanas";
import { placarDaMentira, testeAberto, type CompraDeMentira, type VooComprado } from "./placar";

// "O placar", regra 13 da tabela aprovada pelo dono em 24/12/2026:
// https://claude.ai/artifact/7yhcxPn8TJS6xahchK5j6W
const ROTINA: Rotina = rotinaDe(
  [
    { id: "ida", active: true, ...PONTE_AEREA.rioSp },
    { id: "volta", active: true, ...PONTE_AEREA.spRio },
  ],
  "Rio de Janeiro",
) ?? { ida: null, volta: null };
const compra = (dia: string, cents: number, over: Partial<CompraDeMentira> = {}) => ({
  de: "Rio de Janeiro",
  para: "São Paulo",
  dia,
  price_cents: cents,
  decidido_em: "2027-01-08T12:00:00Z", // sexta
  ...over,
});
const voo = (
  local: string,
  cents: number | null,
  over: Partial<VooComprado> = {},
): VooComprado => ({
  origin: "SDU",
  destination: "CGH",
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  airline: "G3",
  valorCents: cents,
  ...over,
});
const placar = (
  compras: CompraDeMentira[],
  voos: VooComprado[] = [],
  domingo = "2027-01-10",
  inicio: string | null = "2027-01-08T12:00:00Z", // sexta
) =>
  // O "R$" sai com espaço que não quebra a linha.
  placarDaMentira({
    inicio,
    compras,
    voos,
    rotina: ROTINA,
    domingo,
    timeZone: "America/Sao_Paulo",
  })?.map((l) => l.replaceAll("\u00a0", " ")) ?? null;

describe("placar da compra de mentira", () => {
  it("diz quantos trechos compraria e compara só os que a pessoa também comprou", () => {
    const linhas = placar(
      [compra("2027-03-07", 24000), compra("2027-03-14", 26000), compra("2027-03-21", 29000)],
      [voo("2027-03-08T07:00", 30000), voo("2027-03-15T07:00", 31000)],
    );
    expect(linhas).toEqual([
      "Compra de mentira (semana 1 de 4)",
      "O app compraria 3 trechos, por R$ 790 no total.",
      "Nos 2 que você também comprou: app R$ 500, você R$ 610.",
    ]);
  });
  it("um trecho só, e nenhum comprado", () => {
    expect(placar([compra("2027-03-07", 24000)])).toEqual([
      "Compra de mentira (semana 1 de 4)",
      "O app compraria 1 trecho, por R$ 240.",
    ]);
  });
  it("um só em comum", () => {
    expect(placar([compra("2027-03-07", 24000)], [voo("2027-03-08T07:00", 30000)])?.at(-1)).toBe(
      "No que você também comprou: app R$ 240, você R$ 300.",
    );
  });
  it("compra sem valor em reais ou de ônibus não entra na comparação", () => {
    expect(placar([compra("2027-03-07", 24000)], [voo("2027-03-08T07:00", null)])).toHaveLength(2);
    expect(
      placar([compra("2027-03-07", 24000)], [voo("2027-03-08T07:00", 9000, { airline: "BUS" })]),
    ).toHaveLength(2);
  });
  it("sai em quatro domingos e para", () => {
    const c = [compra("2027-03-07", 24000)];
    expect(placar(c, [], "2027-01-31")?.[0]).toBe("Compra de mentira (semana 4 de 4)");
    expect(placar(c, [], "2027-02-07")).toBeNull();
    const noDomingo = "2027-01-10T11:00:00Z";
    expect(placar(c, [], "2027-01-31", noDomingo)?.[0]).toContain("semana 4 de 4");
    expect(placar(c, [], "2027-02-07", noDomingo)).toBeNull();
  });
  it("conferiu e nada coube: diz isso; não conferiu nada: sem placar", () => {
    expect(placar([])).toEqual([
      "Compra de mentira (semana 1 de 4)",
      "O app ainda não compraria nada: nenhum preço se confirmou dentro das regras.",
    ]);
    expect(placar([], [], "2027-01-10", null)).toBeNull();
  });
  it("o teste dura 28 dias da primeira conferência", () => {
    const aberto = (inicio: string | null, hoje: string) =>
      testeAberto(inicio, hoje, "America/Sao_Paulo");
    expect(aberto(null, "2027-01-10")).toBe(true);
    expect(aberto("2027-01-08T12:00:00Z", "2027-01-08")).toBe(true);
    expect(aberto("2027-01-08T12:00:00Z", "2027-02-04")).toBe(true);
    expect(aberto("2027-01-08T12:00:00Z", "2027-02-05")).toBe(false);
  });
});
