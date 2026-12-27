import { describe, expect, it } from "vitest";
import { compararVendas, escolherVoo, type VooVisto } from "./comparar";

// A comparação de duas semanas entre agência e companhia (última entrega, aprovada pelo dono
// em 27/12/2026). Só mede: não muda aviso, teto nem tela.
const opcao = (vendedor: string, reais: number, companhia = false) => ({
  vendedor,
  companhia,
  cents: reais * 100,
});
const comparar = (...opcoes: ReturnType<typeof opcao>[]) => compararVendas(opcoes, "G31001");

describe("quem vende mais barato", () => {
  it("guarda a companhia, a agência mais barata e a mais barata sem risco", () => {
    expect(
      comparar(
        opcao("Gol", 300, true),
        opcao("Decolar", 270),
        opcao("123Milhas", 240),
        opcao("Zupper", 265),
      ),
    ).toEqual({
      voo: "G31001",
      companhia_cents: 30000,
      agencia: "123Milhas",
      agencia_cents: 24000,
      segura: "Zupper",
      segura_cents: 26500,
    });
  });

  it("diferença pequena também conta: aqui se mede, não se recomenda", () => {
    expect(comparar(opcao("Gol", 300, true), opcao("Zupper", 299))?.agencia_cents).toBe(29900);
  });

  it("sem agência, sem companhia ou sem ninguém", () => {
    expect(comparar(opcao("Gol", 300, true))).toMatchObject({
      companhia_cents: 30000,
      agencia: null,
      agencia_cents: null,
      segura_cents: null,
    });
    expect(comparar(opcao("Zupper", 265))).toMatchObject({
      companhia_cents: null,
      agencia_cents: 26500,
    });
    expect(comparar()).toMatchObject({ companhia_cents: null, agencia_cents: null });
  });
});

describe("o voo de cada dia", () => {
  const voo = (
    rota: "ida" | "volta",
    date: string,
    cents: number,
    numero = "G3 1001",
  ): VooVisto => ({
    origin: rota === "ida" ? "SDU" : "CGH",
    destination: rota === "ida" ? "CGH" : "SDU",
    date,
    airline: "G3",
    flightNumber: numero,
    cents,
  });
  const IDA = voo("ida", "2027-03-07", 26000);
  const VOLTA = voo("volta", "2027-03-11", 30000);

  it("o mais barato que ainda não foi comparado", () => {
    expect(escolherVoo([VOLTA, IDA], [])).toMatchObject({ date: "2027-03-07", numero: "G31001" });
  });

  it("reveza os sentidos: ontem foi ida, hoje é volta", () => {
    const ontem = [{ origin: "SDU", destination: "CGH", date: "2027-03-14" }];
    expect(escolherVoo([IDA, VOLTA], ontem)?.date).toBe("2027-03-11");
    // Sem voo no outro sentido, segue no mesmo.
    expect(escolherVoo([IDA], ontem)?.date).toBe("2027-03-07");
  });

  it("não repete a data já comparada, nem usa voo sem número", () => {
    expect(escolherVoo([IDA], [IDA])).toBeNull();
    expect(escolherVoo([voo("ida", "2027-03-07", 26000, "")], [])).toBeNull();
  });
});
