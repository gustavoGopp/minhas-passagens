import { describe, expect, it } from "vitest";
import { sobraDoMes } from "@/lib/mentira/regras";
import {
  datasParaVerOVoo,
  cuidadoPelaRotina,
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
    expect(primeira("2027-01-04")).toBe("2027-01-21");
    expect(primeira("2027-01-10")).toBe("2027-03-18");
  });
});

describe("a fonte grátis não avisa o voo de que a rotina já cuida", () => {
  const rota = { origin: "CGH", destination: "SDU" };
  const slots = [
    { weekday: 4, from: "18:00", to: "23:59" },
    { weekday: 5, from: "00:00", to: "13:00" },
  ];
  const volta = {
    ...rota,
    dias: [4, 5],
    slots,
    monitores: [{ id: "volta", ...rota, slots, airlines: ["G3"], allow_connections: false }],
  };
  const tetos = new Map([["volta", 26000]]);
  const cuida = (date: string, time: string, priceCents: number, para = "SDU") =>
    cuidadoPelaRotina(
      { ida: null, volta },
      { origin: "CGH", destination: para },
      "2027-01-11",
      tetos,
    )({ date, time, priceCents });

  it("no dia, no horário e no teto da rotina: cala", () => {
    expect(cuida("2027-03-18", "19:10", 24200)).toBe(true);
    expect(cuida("2027-03-19", "09:00", 26000)).toBe(true);
  });

  it("outro dia, outro horário, acima do teto, longe demais ou outra rota: segue avisando", () => {
    expect(cuida("2027-03-20", "09:00", 24200)).toBe(false);
    expect(cuida("2027-03-18", "12:00", 24200)).toBe(false);
    expect(cuida("2027-03-19", "09:00", 35000)).toBe(false);
    expect(cuida("2027-08-19", "19:10", 24200)).toBe(false);
    expect(cuida("2027-03-18", "19:10", 24200, "GIG")).toBe(false);
  });

  it("na conta do mês, sobra para as 14 comparações de quem vende", () => {
    // 4 calendários e os voos de cada dia, mais uma comparação de quem vende por dia (14).
    let cabem = 240;
    let comparacoes = 0;
    for (let d = 1; d <= 31; d++) {
      const hoje = `2027-01-${String(d).padStart(2, "0")}`;
      cabem -= 4;
      cabem -= voosQueCabem(cabem, hoje);
      if (comparacoes < 14 && sobraDoMes(cabem, `${hoje}T12:00:00Z`) >= 1) {
        cabem--;
        comparacoes++;
      }
    }
    expect(comparacoes).toBe(14);
    expect(cabem).toBeGreaterThanOrEqual(0);
  });
});
