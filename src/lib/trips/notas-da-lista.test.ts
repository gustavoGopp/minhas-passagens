import { describe, expect, it } from "vitest";
import { notasDaLista } from "./notas-da-lista";
import type { TripAlert } from "./rules";

// Decisão do dono em 02/12: na lista de Passagens, só as notas que pedem ação.
const aviso = (type: TripAlert["type"], flightIds: string[]): TripAlert => ({
  key: `${type}:${flightIds.join(",")}`,
  type,
  severity: "medium",
  title: "",
  detail: "",
  flightIds,
  bookingIds: [],
});

describe("notas na lista de Passagens", () => {
  it("check-in aberto e compra repetida, cada uma no seu voo", () => {
    const notas = notasDaLista([aviso("checkin", ["f1"]), aviso("duplicate", ["f2", "f3"])]);
    expect(notas.get("f1")).toEqual([{ texto: "Check-in aberto", tom: "ok" }]);
    expect(notas.get("f2")).toEqual([{ texto: "Compra repetida", tom: "problema" }]);
    expect(notas.get("f3")).toEqual([{ texto: "Compra repetida", tom: "problema" }]);
  });

  it("as duas no mesmo voo: o problema primeiro", () => {
    const notas = notasDaLista([aviso("checkin", ["f1"]), aviso("duplicate", ["f1", "f2"])]);
    expect(notas.get("f1")?.map((n) => n.texto)).toEqual(["Compra repetida", "Check-in aberto"]);
  });

  it("os outros avisos não viram nota na lista", () => {
    const notas = notasDaLista([
      aviso("conflict", ["f1", "f2"]),
      aviso("missing_leg", ["f1", "f2"]),
      aviso("missing_return", ["f2"]),
      aviso("check_date", ["f1"]),
    ]);
    expect(notas.size).toBe(0);
  });
});
