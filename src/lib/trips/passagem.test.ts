import { describe, expect, it } from "vitest";
import { chegada, compradaEm, diaDoTrecho, nomesDosTrechos, resumoDaPassagem } from "./passagem";

// Hoje é terça, 01/12/2026, 09:00 em Brasília. Exemplos do protótipo aprovado (A3).
const now = "2026-12-01T12:00:00.000Z";
const trecho = (origin: string, destination: string, departs_at = "2026-12-02T10:00:00.000Z") => ({
  origin,
  destination,
  departs_at,
});

describe("resumo da passagem", () => {
  it("ida e volta quando o segundo trecho desfaz o primeiro", () => {
    const t = [trecho("SDU", "CGH"), trecho("CGH", "SDU")];
    expect(resumoDaPassagem("G3", t)).toBe("Gol, ida e volta");
    expect(nomesDosTrechos(t)).toEqual(["Ida", "Volta"]);
  });

  it("um trecho só", () => {
    expect(resumoDaPassagem("BUS", [trecho("CGH", "SDU")])).toBe("Ônibus, só ida");
    expect(nomesDosTrechos([trecho("CGH", "SDU")])).toEqual(["Ida"]);
  });

  it("conexão ou mais trechos: numerados", () => {
    const t = [trecho("SDU", "GRU"), trecho("GRU", "SSA")];
    expect(resumoDaPassagem("LA", t)).toBe("LATAM, 2 trechos");
    expect(nomesDosTrechos(t)).toEqual(["Trecho 1", "Trecho 2"]);
    const tres = [trecho("SDU", "CGH"), trecho("CGH", "SDU"), trecho("SDU", "CGH")];
    expect(resumoDaPassagem("AD", tres)).toBe("Azul, 3 trechos");
  });
});

describe("dia do trecho, no horário local do aeroporto", () => {
  it("hoje e amanhã dizem a palavra", () => {
    expect(diaDoTrecho(trecho("SDU", "CGH", "2026-12-01T22:00:00.000Z"), now)).toBe(
      "hoje, terça 01/12",
    );
    expect(diaDoTrecho(trecho("SDU", "CGH", "2026-12-02T10:00:00.000Z"), now)).toBe(
      "amanhã, quarta 02/12",
    );
  });

  it("outros dias: o dia da semana e a data; ano só quando não é o de agora", () => {
    expect(diaDoTrecho(trecho("CGH", "SDU", "2026-12-04T22:00:00.000Z"), now)).toBe("sexta 04/12");
    expect(diaDoTrecho(trecho("SDU", "CGH", "2026-11-24T10:00:00.000Z"), now)).toBe("terça 24/11");
    expect(diaDoTrecho(trecho("SDU", "CGH", "2027-01-03T10:00:00.000Z"), now)).toBe(
      "domingo 03/01/2027",
    );
  });

  it("23:30 de 31/12 em Brasília ainda é 31/12", () => {
    expect(diaDoTrecho(trecho("CGH", "SDU", "2027-01-01T02:30:00.000Z"), now)).toBe("quinta 31/12");
  });
});

describe("onde e quando foi comprada", () => {
  it("data e canal em palavras", () => {
    expect(compradaEm("2026-11-18", "airline", null)).toBe("18/11/2026, no site da companhia");
    expect(compradaEm("2026-11-18", "agency", "Decolar")).toBe(
      "18/11/2026, numa agência online (Decolar)",
    );
    expect(compradaEm(null, "miles", null)).toBe("com milhas");
    expect(compradaEm("2026-11-18", "corporate", null)).toBe("18/11/2026, pelo corporativo");
  });
});

describe("chegada", () => {
  const voo = (departs_at: string, arrives_at: string | null) => ({
    origin: "CGH",
    destination: "SDU",
    departs_at,
    arrives_at,
  });
  it("no mesmo dia, só a hora; em outro dia, o dia da semana junto", () => {
    expect(chegada(voo("2026-12-04T22:00:00.000Z", "2026-12-04T23:05:00.000Z"))).toBe("20:05");
    // Ônibus das 22:00 de sexta que chega 04:30 de sábado (Brasília).
    expect(chegada(voo("2026-12-19T01:00:00.000Z", "2026-12-19T07:30:00.000Z"))).toBe(
      "sábado 04:30",
    );
    expect(chegada(voo("2026-12-04T22:00:00.000Z", null))).toBeNull();
  });
});
