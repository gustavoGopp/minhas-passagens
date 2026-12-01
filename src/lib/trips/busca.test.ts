import { describe, expect, it } from "vitest";
import { buscarViagens } from "./busca";

const voo = (
  id: string,
  booking_id: string,
  origin: string,
  destination: string,
  airline = "G3",
  extra: { origin_place?: string; destination_place?: string } = {},
) => ({ id, booking_id, origin, destination, airline, ...extra });

const viagens = [
  voo("f1", "b1", "SDU", "CGH"),
  voo("f2", "b1", "CGH", "SDU"),
  voo("f3", "b2", "GIG", "SSA", "LA"),
  voo("f4", "b3", "CGH", "SDU", "BUS", {
    origin_place: "Barra Funda",
    destination_place: "Leblon",
  }),
];
const localizadores = new Map([
  ["b1", "ABC123"],
  ["b2", "XYZ789"],
  ["b3", "ONIBUS1"],
]);
const ids = (q: string) => buscarViagens(viagens, localizadores, q).map((v) => v.id);

describe("Achar uma passagem", () => {
  it("sem busca, todas", () => {
    expect(ids("")).toEqual(["f1", "f2", "f3", "f4"]);
    expect(ids("   ")).toEqual(["f1", "f2", "f3", "f4"]);
  });

  it("pelo localizador traz todos os trechos da reserva, sem ligar para maiúsculas", () => {
    expect(ids("abc123")).toEqual(["f1", "f2"]);
    expect(ids("XYZ")).toEqual(["f3"]);
  });

  it("pelo aeroporto: código ou cidade, com ou sem acento", () => {
    expect(ids("ssa")).toEqual(["f3"]);
    expect(ids("Salvador")).toEqual(["f3"]);
    expect(ids("sao paulo")).toEqual(["f1", "f2", "f4"]);
  });

  it("pela companhia, e o ônibus pelos pontos", () => {
    expect(ids("latam")).toEqual(["f3"]);
    expect(ids("onibus")).toEqual(["f4"]);
    expect(ids("leblon")).toEqual(["f4"]);
  });

  it("nada combina: lista vazia", () => {
    expect(ids("azul")).toEqual([]);
  });
});
