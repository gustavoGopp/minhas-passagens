import { describe, expect, it } from "vitest";
import { caminhoDaCompra, lerVoo, type VooParaAbrir } from "./link";

const voo: VooParaAbrir = {
  origin: "SDU",
  destination: "CGH",
  date: "2027-03-08",
  time: "07:10",
  airline: "G3",
  numero: "G31001",
  cents: 24000,
  monitorId: "0b6f6f0e-3c0c-4d5e-9a55-0c8f4a1d2b3c",
};
const params = (caminho: string) =>
  Object.fromEntries(new URL(caminho, "http://app.local").searchParams);

describe("o caminho para abrir a compra de um voo", () => {
  it("vai e volta sem perder nada", () => {
    const caminho = caminhoDaCompra({ ...voo, flightNumber: "G3 1001" });
    expect(caminho).toMatch(/^\/app\/comprar\?/);
    expect(lerVoo(params(caminho ?? ""))).toEqual(voo);
  });
  it("sem o número do voo não há como abrir aquele voo", () => {
    expect(caminhoDaCompra({ ...voo, flightNumber: null })).toBeNull();
    expect(caminhoDaCompra({ ...voo, airline: "", flightNumber: "1001" })).toBeNull();
  });
  it("endereço alterado ou incompleto é recusado", () => {
    const certo = params(caminhoDaCompra({ ...voo, flightNumber: "1001" }) ?? "");
    expect(lerVoo(certo)).not.toBeNull();
    for (const errado of [
      { de: "SDUX" },
      { para: "SDU" },
      { dia: "2027-02-30" },
      { hora: "25:00" },
      { voo: "G3'1001" },
      { visto: "-1" },
      { visto: "abc" },
    ])
      expect(lerVoo({ ...certo, ...errado }), JSON.stringify(errado)).toBeNull();
    expect(lerVoo({})).toBeNull();
    expect(lerVoo({ ...certo, monitor: "x" })?.monitorId).toBeNull();
  });
});
