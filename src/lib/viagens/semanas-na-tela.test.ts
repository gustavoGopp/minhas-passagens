import { describe, expect, it } from "vitest";
import { BUS } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { faltamAte, linhaDaSemana, periodo, porMes } from "./semanas-na-tela";

const voo = (id: string, origin: string, departs_at: string, airline = "Gol") =>
  ({ id, booking_id: `b-${id}`, origin, destination: "XXX", departs_at, airline }) as FlightRow;
const comprada = (id: string, origin: string, quando: string, airline?: string): Perna => ({
  tipo: "comprada",
  voo: voo(id, origin, quando, airline),
  passou: false,
});
const falta = (datas: string[]): Perna => ({
  tipo: "falta",
  datas,
  preco: null,
  monitorId: "m",
  trecho: { de: "A", para: "B", dia: datas[0] },
  soltar: [],
});
const semana = (ida: Perna | null, volta: Perna | null, mais: Partial<Semana> = {}): Semana => ({
  inicio: "2027-01-10",
  fim: "2027-01-16",
  ida,
  volta,
  outras: [],
  feriados: [],
  ...mais,
});
const idaComprada = comprada("i", "SDU", "2027-01-10T20:30:00Z");
const voltaComprada = comprada("v", "CGH", "2027-01-14T22:10:00Z");

describe("a linha de uma semana em Viagens", () => {
  it("comprada: os dias da viagem e a hora de cada trecho", () => {
    expect(linhaDaSemana(semana(idaComprada, voltaComprada))).toMatchObject({
      tipo: "pronta",
      dias: "10 a 14/01",
      texto: "dom 17:30, qui 19:10",
    });
  });
  it("ônibus é dito", () => {
    const onibus = comprada("o", "SDU", "2027-01-11T02:00:00Z", BUS);
    expect(linhaDaSemana(semana(onibus, voltaComprada)).texto).toBe(
      "dom 23:00 de ônibus, qui 19:10",
    );
  });
  it("falta um trecho: diz qual, e o período vai até o último dia em que dá para viajar", () => {
    const l = linhaDaSemana(semana(idaComprada, falta(["2027-01-14", "2027-01-15"])));
    expect(l).toMatchObject({
      tipo: "falta",
      dias: "10 a 15/01",
      texto: "dom 17:30, falta a volta",
    });
  });
  it("faltam os dois; com feriado, o nome dele", () => {
    const pernas = [falta(["2027-01-24", "2027-01-25"]), falta(["2027-01-28"])] as const;
    expect(linhaDaSemana(semana(...pernas)).texto).toBe("Faltam a ida e a volta");
    expect(linhaDaSemana(semana(...pernas, { feriados: ["Aniversário de São Paulo"] })).texto).toBe(
      "Faltam a ida e a volta. Aniversário de São Paulo",
    );
  });
  it("semana sem viagem: feriado ou “Não viajo”, com o que desfazer", () => {
    const f: Perna = { tipo: "feriado" };
    expect(linhaDaSemana(semana(f, f, { feriados: ["Carnaval"] }))).toMatchObject({
      tipo: "folga",
      dias: "10 a 16/01",
      texto: "Carnaval. Não precisa viajar",
      marcas: [],
    });
    const nao = (id: string): Perna => ({ tipo: "sem-viagem", marcas: [id] });
    expect(linhaDaSemana(semana(nao("1"), nao("2")))).toMatchObject({
      tipo: "folga",
      texto: "Você não viaja",
      marcas: ["1", "2"],
    });
  });
  it("só um lado sem viagem: a semana segue pronta e dá para desfazer", () => {
    expect(
      linhaDaSemana(semana({ tipo: "sem-viagem", marcas: ["1"] }, voltaComprada)),
    ).toMatchObject({ tipo: "pronta", texto: "não vou na ida, qui 19:10", marcas: ["1"] });
    expect(linhaDaSemana(semana(idaComprada, { tipo: "outro-meio" })).texto).toBe(
      "dom 17:30, volta por outro meio",
    );
    expect(
      linhaDaSemana(
        semana(idaComprada, { tipo: "sem-uso", voo: voo("v", "CGH", "2027-01-14T22:10:00Z") }),
      ).texto,
    ).toBe("dom 17:30, qui 19:10 que não vou usar");
  });
});

describe("a tela inteira", () => {
  it("período na virada do mês", () => {
    expect(periodo("2027-01-31", "2027-02-04")).toBe("31/01 a 04/02");
    expect(periodo("2027-01-31", "2027-01-31")).toBe("31/01");
  });
  it("a semana entra no mês em que termina", () => {
    const virada = semana(
      comprada("i", "SDU", "2027-01-31T20:30:00Z"),
      comprada("v", "CGH", "2027-02-04T22:10:00Z"),
      { inicio: "2027-01-31", fim: "2027-02-06" },
    );
    const grupos = porMes([semana(idaComprada, voltaComprada), virada].map(linhaDaSemana));
    expect(grupos.map((g) => [g.mes, g.linhas.length])).toEqual([
      ["Janeiro", 1],
      ["Fevereiro", 1],
    ]);
  });
  it("quantos trechos faltam, e até quando", () => {
    const f = falta(["2027-01-14"]);
    expect(faltamAte([semana(f, f), semana(idaComprada, f)])).toBe("Faltam 3 trechos até 16/01.");
    expect(faltamAte([semana(idaComprada, f)])).toBe("Falta 1 trecho até 16/01.");
    expect(faltamAte([semana(idaComprada, voltaComprada)])).toBe("Tudo comprado até 16/01.");
  });
});
