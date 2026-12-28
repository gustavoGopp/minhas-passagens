import { describe, expect, it } from "vitest";
import {
  datasParaVerOVoo,
  diasDaRotina,
  filtroDaBusca,
  horasDoGoogle,
  pedidosDaRotina,
  voosQueCabem,
} from "./rotina-no-google";

// "Google toda manhã, grátis": escolha do dono em 28/12/2026.
describe("o horário da rotina no formato do Google", () => {
  it("horas cheias: a volta de quinta depois das 18h e a de sexta até as 13h", () => {
    expect(horasDoGoogle({ from: "18:00", to: "23:59" })).toBe("18,23");
    expect(horasDoGoogle({ from: "00:00", to: "13:00" })).toBe("0,12");
    expect(horasDoGoogle({ from: "00:00", to: "23:59" })).toBe("0,23");
  });

  it("horário quebrado encolhe, para nunca entrar voo fora do pedido", () => {
    expect(horasDoGoogle({ from: "17:30", to: "21:30" })).toBe("18,20");
    expect(horasDoGoogle({ from: "10:15", to: "10:45" })).toBeNull();
  });
});

describe("as buscas de calendário de um sentido", () => {
  const noite = { from: "18:00", to: "23:59" };
  const manha = { from: "00:00", to: "13:00" };

  it("uma por horário, com todas as datas dele", () => {
    const pedidos = pedidosDaRotina(
      [
        { date: "2027-03-18", windows: [noite] },
        { date: "2027-03-19", windows: [manha] },
        { date: "2027-03-25", windows: [noite] },
      ],
      [],
    );
    expect(pedidos).toEqual([
      { horas: "18,23", datas: new Set(["2027-03-18", "2027-03-25"]) },
      { horas: "0,12", datas: new Set(["2027-03-19"]) },
    ]);
  });

  it("o dia que o feriado abre pega carona no mesmo horário, sem gastar outra busca", () => {
    const pedidos = pedidosDaRotina(
      [{ date: "2027-03-18", windows: [noite] }],
      [
        { date: "2027-03-24", windows: [noite] },
        { date: "2027-03-27", windows: [{ from: "00:00", to: "23:59" }] },
      ],
    );
    expect(pedidos).toEqual([{ horas: "18,23", datas: new Set(["2027-03-18", "2027-03-24"]) }]);
  });

  it("trocar horário, companhia ou conexão muda o filtro; a ordem das companhias, não", () => {
    const m = { airlines: ["LA", "G3"], allow_connections: false };
    const base = filtroDaBusca("18,23", m);
    expect(base).toBe("18,23|G3,LA|direto");
    expect(filtroDaBusca("18,23", { ...m, airlines: ["G3", "JJ"] })).toBe(base);
    expect(filtroDaBusca("17,23", m)).not.toBe(base);
    expect(filtroDaBusca("18,23", { ...m, airlines: ["G3"] })).not.toBe(base);
    expect(filtroDaBusca("18,23", { ...m, allow_connections: true })).not.toBe(base);
  });
});

describe("quantas buscas por data cabem no dia", () => {
  it("no dia 1º, com o mês inteiro pela frente, 2; o mês todo fecha sem passar de 240", () => {
    expect(voosQueCabem(240, "2027-01-01")).toBe(2);
    let sobra = 240;
    for (let d = 1; d <= 31; d++) {
      const hoje = `2027-01-${String(d).padStart(2, "0")}`;
      sobra -= 4;
      expect(sobra).toBeGreaterThanOrEqual(0);
      sobra -= voosQueCabem(sobra, hoje);
    }
    expect(sobra).toBeGreaterThanOrEqual(1);
  });

  it("com o mês no fim das buscas, os calendários dos outros dias vêm antes", () => {
    expect(voosQueCabem(12, "2027-01-28")).toBe(0);
    expect(voosQueCabem(25, "2027-01-29")).toBe(4);
    expect(voosQueCabem(0, "2027-01-31")).toBe(0);
  });
});

describe("quais datas ganham a busca do voo", () => {
  it("as que cabem no teto: nunca buscada, buscada há mais tempo, mais barata, mais próxima", () => {
    const datas = [
      { date: "2027-02-04", cents: 24000 },
      { date: "2027-02-11", cents: 25000 },
      { date: "2027-02-18", cents: 25000 },
      { date: "2027-02-25", cents: 26001 },
      { date: "2027-03-02", cents: null },
      { date: "2027-03-04", cents: 26000 },
    ];
    const buscadas = new Map([
      ["2027-02-04", "2027-01-10"],
      ["2027-02-11", "2027-01-08"],
    ]);
    const escolher = (vagas: number) =>
      datasParaVerOVoo(datas, buscadas, 26000, vagas, "2027-01-11").map((d) => d.date);
    expect(escolher(9)).toEqual([
      "2027-02-18",
      "2027-03-04",
      "2027-02-11",
      "2027-02-04",
      "2027-03-02",
    ]);
    expect(escolher(1)).toEqual(["2027-02-18"]);
    expect(escolher(0)).toEqual([]);
  });

  it("a viagem das próximas semanas passa na frente, a não ser que o voo já foi aberto há pouco", () => {
    const datas = [
      { date: "2027-03-18", cents: 20000 },
      { date: "2027-01-21", cents: 26000 },
    ];
    const primeira = (buscadaEm: string) =>
      datasParaVerOVoo(datas, new Map([["2027-01-21", buscadaEm]]), 26000, 1, "2027-01-11")[0].date;
    expect(primeira("2027-01-08")).toBe("2027-01-21");
    expect(primeira("2027-01-10")).toBe("2027-03-18");
  });
});

describe("a fonte grátis não avisa os dias da rotina", () => {
  const sentido = (origin: string, destination: string, dias: number[]) => ({
    origin,
    destination,
    dias,
    slots: dias.map((d) => ({ weekday: d, from: "00:00", to: "23:59" })),
    monitores: [],
  });
  const rotina = { ida: sentido("SDU", "CGH", [0, 1]), volta: sentido("CGH", "SDU", [4, 5]) };
  const volta = diasDaRotina(rotina, { origin: "CGH", destination: "SDU" }, "2027-01-11");

  it("quinta e sexta da volta, até 5 meses; sábado e outra rota, não", () => {
    expect(volta("2027-03-18")).toBe(true);
    expect(volta("2027-03-19")).toBe(true);
    expect(volta("2027-03-20")).toBe(false);
    expect(volta("2027-08-19")).toBe(false);
    const outra = diasDaRotina(rotina, { origin: "CGH", destination: "GIG" }, "2027-01-11");
    expect(outra("2027-03-18")).toBe(false);
    expect(
      diasDaRotina(null, { origin: "CGH", destination: "SDU" }, "2027-01-11")("2027-03-18"),
    ).toBe(false);
  });
});
