import { describe, expect, it } from "vitest";
import type { FlightRow } from "@/lib/trips/draft";
import { conselhosDoNaoUso } from "./nao-uso";

// "Comprei, mas não vou usar", exemplos 18 e 19 da tabela aprovada pelo dono em 25/12/2026.
const AGORA = "2027-03-01T15:00:00Z";
const voo = (
  id: string,
  rota: string,
  local: string,
  over: Partial<FlightRow> = {},
): FlightRow => ({
  id,
  booking_id: "b1",
  airline: "LA",
  flight_number: null,
  origin: rota.split(">")[0],
  destination: rota.split(">")[1],
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
  ...over,
});
const IDA = voo("ida", "SDU>CGH", "2027-03-08T07:00");
const VOLTA = voo("volta", "CGH>SDU", "2027-03-11T19:00");
const conselhos = (f: FlightRow, daPassagem: FlightRow[]) =>
  conselhosDoNaoUso({ f, daPassagem, now: AGORA });

describe("exemplo 18: ida e volta na mesma compra", () => {
  it("só a ida sem uso: a volta corre risco se ele não avisar até a hora da ida", () => {
    expect(conselhos(IDA, [IDA, VOLTA])).toEqual([
      "A LATAM pode cancelar a volta de 11/03 se você faltar à ida. Avise a companhia até 08/03, 7h, que você vai usar a volta.",
    ]);
  });
  it("só a volta sem uso: não há esse risco", () => {
    expect(conselhos(VOLTA, [IDA, VOLTA])).toEqual([]);
  });
  it("a volta também não vai ser usada: nada a avisar", () => {
    expect(conselhos(IDA, [IDA, { ...VOLTA, sem_uso: "nao_viajo" }])).toEqual([]);
  });
  it("fora do Brasil a regra da ANAC não garante a volta: manda falar antes", () => {
    const ida = voo("ida", "GIG>MIA", "2027-03-08T07:00");
    const volta = voo("volta", "MIA>GIG", "2027-03-11T19:00");
    expect(conselhos(ida, [ida, volta])[0]).toMatch(/Fale com a companhia antes de 08\/03, 7h/);
  });
});

describe("exemplo 19: dinheiro que ainda dá para salvar", () => {
  it("ônibus: lembra de cancelar com quem vendeu", () => {
    const onibus = { ...VOLTA, airline: "BUS" };
    expect(conselhos(onibus, [onibus])).toEqual([
      "Cancele o ônibus com quem vendeu antes da saída: costuma dar reembolso. Depois me diga “cancelei”.",
    ]);
  });
});
