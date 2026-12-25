import { expect, it } from "vitest";
import { conferenciaDevida } from "./conferencia";

it("uma por dia, depois das 3h de Brasília", () => {
  const ontem = "2027-01-07T06:10:00Z"; // 3h10
  expect(conferenciaDevida(ontem, "2027-01-08T05:59:00Z")).toBe(false); // 2h59
  expect(conferenciaDevida(ontem, "2027-01-08T06:00:00Z")).toBe(true);
  expect(conferenciaDevida("2027-01-08T06:00:00Z", "2027-01-08T23:00:00Z")).toBe(false);
  expect(conferenciaDevida(null, "2027-01-08T12:00:00Z")).toBe(true);
});
