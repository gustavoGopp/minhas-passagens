import { describe, expect, it } from "vitest";
import type { HolidayEvent } from "@/lib/holidays/types";
import type { BookingRow } from "@/lib/trips/draft";
import { spendByMonth } from "@/lib/trips/reports";
import { cenario, codigoDa, semanaDo } from "./avaliacao/cenario";
import { emTexto } from "./blocos";
import { buscarViagens } from "./buscar";
import { finsDeSemana, montarContexto, paraOModelo, type Contexto } from "./contexto";
import { somarGastos } from "./gastos";
import { mostrar } from "./mostrar";
import type { PedidoDeGastos } from "./schema";

const c = cenario();
const linhas = (codigos: string[], x: Contexto = c, frase = "") =>
  mostrar(codigos, x, [], frase).blocos.map((b) => emTexto(b).replace(/\u00a0/g, " "));

/** O mesmo contexto com outras compras. */
function comCompras(mudar: (b: BookingRow) => BookingRow, now = c.now): Contexto {
  const bookings = [...c.passagens.values()].map(mudar);
  return montarContexto({
    ...c,
    now,
    bookings,
    flights: [...c.viagens, ...c.historico],
    meses: spendByMonth(bookings),
  });
}

describe("fim de semana em casa", () => {
  it("fica entre a volta de uma semana e a ida da seguinte", () => {
    const x = finsDeSemana(c).find((f) => f.sabado === "2027-01-09")!;
    expect(x.domingo).toBe("2027-01-10");
    expect(linhas([`s${x.volta + 1}.volta`, `s${x.ida + 1}.ida`])).toEqual([
      expect.stringContaining("07/01/2027 às 19:00"),
      expect.stringContaining("11/01/2027 às 07:30"),
    ]);
    for (const f of finsDeSemana(c)) expect(new Date(`${f.sabado}T12:00Z`).getUTCDay()).toBe(6);
  });
  it("semana escondida no meio não junta duas que não se encostam", () => {
    const semanas = c.semanas!.filter((_, i) => i !== 3);
    expect(finsDeSemana({ ...c, semanas })).toHaveLength(semanas.length - 2);
    expect(finsDeSemana({ ...c, semanas: null })).toEqual([]);
  });
});

describe("os cartões", () => {
  it("o trecho que falta traz os dias, o preço visto e o caminho da compra", () => {
    const [b] = mostrar([`${semanaDo(c, "2027-01-21")}.volta`], c, [], "").blocos;
    expect(b).toEqual({
      tipo: "falta",
      nome: "Volta",
      datas: "21 ou 22/01",
      rota: "CGH → SDU",
      preco: { valor: "R$\u00a0243", quando: "qui 21/01 às 20:10, visto ontem" },
      href: "/app/trecho/volta-2027-01-21",
    });
  });
  it("cada viagem aparece uma vez, mesmo pedida por dois códigos", () => {
    expect(linhas([codigoDa(c, "ida-11-01"), `${semanaDo(c, "2027-01-11")}.ida`])).toHaveLength(1);
  });
  it("lista longa diz quantas ficaram de fora", () => {
    const todas = c.semanas!.map((_, i) => `s${i + 1}`);
    expect(linhas(todas).at(-1)).toMatch(/^E mais \d+\.$/);
  });
  it("hora de chegada e valor pago só quando ela pergunta", () => {
    const v = [codigoDa(c, "volta-07-01")];
    expect(linhas(v)[0]).not.toMatch(/custou|chegada/);
    expect(linhas(v, c, "quanto paguei nessa?")[0]).toContain("custou R$ 238,00");
    expect(linhas(v, c, "que horas eu chego?")[0]).toContain("a de chegada não está cadastrada");
    const comChegada = {
      ...c,
      viagens: c.viagens.map((f) => ({ ...f, arrives_at: "2027-01-07T23:05:00Z" })),
    };
    expect(linhas(v, comChegada, "que horas eu chego?")[0]).toMatch(/Chega .*20:05/);
  });
});

describe("viagens fora do contexto", () => {
  it("as já feitas e as canceladas ganham código e cartão, sem valor nem localizador", () => {
    const x = comCompras(
      (b) => (b.id === "ida-15-03" ? { ...b, status: "cancelled" } : b),
      "2027-01-10T12:00:00Z",
    );
    const feitas = buscarViagens({ de: "2026-12-01", ate: "2027-01-09", situacao: "todas" }, x);
    expect(feitas).toMatchObject({
      total: 4,
      viagens: [{ dia: "dom 27/12/2026", ja_saiu: true, situacao: "valendo" }, {}, {}, {}],
    });
    const canceladas = buscarViagens(
      { de: "2027-01-01", ate: "2027-12-31", situacao: "canceladas" },
      x,
    ) as { viagens: { codigo: string; situacao: string }[] };
    expect(canceladas.viagens).toMatchObject([{ situacao: "cancelada" }]);
    expect(linhas([canceladas.viagens[0].codigo], x)[0]).toMatch(/15\/03.*Cancelada/);
    expect(JSON.stringify([feitas, canceladas])).not.toMatch(/FICT01|Fictícia|Buser|245/);
  });
  it("datas fora do formato voltam como erro para a IA", () => {
    for (const p of [
      { de: "ontem", ate: "2027-01-01" },
      { de: "2027-02-01", ate: "2027-01-01" },
    ])
      expect(buscarViagens({ ...p, situacao: "todas" }, c)).toHaveProperty("erro");
  });
});

describe("gastos", () => {
  const pedido: PedidoDeGastos = {
    de: "2026-01",
    ate: "2026-12",
    meio: "tudo",
    companhia: "todas",
  };
  const conta = (p: Partial<PedidoDeGastos>, x = c, qual = "g1") => {
    const r = somarGastos({ ...pedido, ...p }, x, "g1");
    if ("erro" in r) return [r.erro];
    return (r.blocos.get(qual) ?? []).map((b) => emTexto(b).replace(/\u00a0/g, " "));
  };
  const NOV = { de: "2026-11", ate: "2026-11" };
  it("o mês e o ano são os da tela Gastos", () => {
    expect(conta(NOV)[0]).toBe("Novembro de 2026: R$ 990,00");
    expect(conta({})[0]).toBe("2026: R$ 2.589,00");
    expect(conta({ de: "2026-10", ate: "2026-10" })[0]).toBe("Outubro de 2026: R$ 0,00");
    expect(conta({ de: "2026-11" })[0]).toBe("Novembro de 2026 a dezembro de 2026: R$ 2.589,00");
  });
  it("só ônibus, só avião ou uma companhia", () => {
    expect(conta({ meio: "onibus" })).toEqual([
      "Só ônibus, 2026: R$ 420,00",
      "3 compras, sem as canceladas.",
    ]);
    expect(conta({ meio: "aviao" })[0]).toContain("R$ 2.169,00");
    expect(conta({ companhia: "LA" })[0]).toBe("Só LATAM, 2026: R$ 505,00");
  });
  it("cancelada conta no total, como na tela Gastos, e não na conta filtrada", () => {
    const x = comCompras((b) => (b.id === "volta-14-01" ? { ...b, status: "cancelled" } : b));
    expect(conta({}, x)[0]).toContain("R$ 2.589,00");
    expect(conta({ meio: "onibus" }, x)).toEqual([
      "Só ônibus, 2026: R$ 270,00",
      "2 compras, sem as canceladas.",
    ]);
  });
  it("outra moeda e passagem sem valor aparecem fora da soma", () => {
    const x = comCompras((b) =>
      b.id === "ida-11-01"
        ? { ...b, currency: "USD", amount_cents: 50000 }
        : b.id === "ida-15-03"
          ? { ...b, amount_cents: null }
          : b,
    );
    const nov = conta(NOV, x);
    expect(nov[0]).toBe("Novembro de 2026: R$ 510,00");
    expect(nov.join(" ")).toMatch(/1 sem valor.*outra moeda: .*500,00/);
    expect(conta({ meio: "aviao" }, x).join(" ")).toMatch(/1 passagem sem valor/);
  });
  it("a mais cara e a média por trecho", () => {
    expect(conta({}, c, "g1.cara")).toEqual([
      expect.stringContaining("28/01/2027 às 19:00"),
      "Pago: R$ 260,00",
    ]);
    expect(conta({ meio: "aviao" }, c, "g1.media")).toContain(
      "Média de CGH → SDU, avião (4 trechos): R$ 246,00",
    );
  });
  it("mês fora do formato volta como erro", () => {
    expect(conta({ de: "novembro" })[0]).toMatch(/YYYY-MM/);
    expect(conta({ de: "2026-12", ate: "2026-11" })[0]).toMatch(/primeiro/);
  });
});

describe("o que vai para a IA", () => {
  it("nada de localizador, passageiro, vendedor, valor pago ou id do banco", () => {
    const texto = JSON.stringify(paraOModelo(c));
    for (const segredo of ["FICT01", "Fictícia", "Buser", "23800", "238", "monitor-", "ida-"])
      expect(texto).not.toContain(segredo);
  });
  it("feriado religioso do calendário da pessoa fica no app", () => {
    const h = (x: Partial<HolidayEvent>): HolidayEvent => ({
      key: "x",
      name: "Folga",
      date: "2027-01-05",
      endDate: "2027-01-05",
      kind: "holiday",
      source: "br_national",
      region: "BR",
      startsAtSunset: false,
      ...x,
    });
    const x = montarContexto({
      ...c,
      bookings: [],
      flights: [],
      feriados: [
        h({}),
        h({ name: "Festa", source: "jewish" }),
        h({ name: "Festa", source: "christian" }),
        h({ name: "Festa", kind: "observance" }),
        h({ name: "Antigo", date: "2026-12-01", endDate: "2026-12-01" }),
        h({ name: "Longe", date: "2027-09-07", endDate: "2027-09-07" }),
      ],
    });
    expect(x.feriados.map((f) => f.name)).toEqual(["Folga"]);
  });
});
