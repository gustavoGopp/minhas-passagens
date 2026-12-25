import { describe, expect, it } from "vitest";
import {
  comparado,
  tituloDe,
  contar,
  enderecoDoPainel,
  faixaDe,
  filtrar,
  filtroDoEndereco,
  porData,
  porRota,
  type ItemDoPainel,
  type PrecoDeUmDia,
} from "./painel";

const item = (campos: Partial<ItemDoPainel>): ItemDoPainel => ({
  id: "m",
  origem: "SDU",
  destino: "CGH",
  titulo: "Monitor",
  tipo: "acima",
  precoCents: 30000,
  alvoCents: 25000,
  ...campos,
});
const dia = (campos: Partial<PrecoDeUmDia>): PrecoDeUmDia => ({
  monitorId: "m",
  origem: "SDU",
  destino: "CGH",
  titulo: "Monitor",
  data: "2027-01-18",
  hora: "06:10",
  companhia: "Gol",
  precoCents: 30000,
  tipo: "acima",
  ...campos,
});

describe("faixas do placar", () => {
  it("cada situação cai numa faixa só", () => {
    expect(faixaDe("alvo")).toBe("alvo");
    expect(faixaDe("perto")).toBe("perto");
    expect(faixaDe("acima")).toBe("acima");
    for (const t of ["sem-preco", "sem-checagem", "ja-partiram"] as const)
      expect(faixaDe(t)).toBe("sem-preco");
    for (const t of ["pausado", "sem-datas", "ja-passou", "sem-chave", "falhou"] as const)
      expect(faixaDe(t)).toBe("parado");
  });

  it("conta todos, e a soma é o total", () => {
    const c = contar([
      item({ tipo: "alvo" }),
      item({ tipo: "alvo" }),
      item({ tipo: "falhou" }),
      item({ tipo: "pausado" }),
    ]);
    expect(c).toEqual({ alvo: 2, perto: 0, acima: 0, "sem-preco": 0, parado: 2 });
  });
});

describe("filtro no endereço", () => {
  it("valor estranho é ignorado", () => {
    expect(filtroDoEndereco({ ver: "alvo", por: "data", q: " rio " })).toEqual({
      ver: "alvo",
      por: "data",
      q: "rio",
    });
    expect(filtroDoEndereco({ ver: "xyz", por: ["data"], q: undefined })).toEqual({
      ver: null,
      por: "rota",
      q: "",
    });
  });

  it("monta o endereço só com o que está ligado", () => {
    expect(enderecoDoPainel({ ver: null, por: "rota", q: "" })).toBe("/app/monitor");
    expect(enderecoDoPainel({ ver: "perto", por: "data", q: "são paulo" })).toBe(
      "/app/monitor?ver=perto&por=data&q=s%C3%A3o+paulo",
    );
  });
});

describe("busca", () => {
  const itens = [
    item({ id: "a", titulo: "Carnaval", origem: "GIG", destino: "SSA" }),
    item({ id: "b", titulo: "Ida para São Paulo" }),
  ];
  const ids = (q: string) => filtrar(itens, { ver: null, q }).map((i) => i.id);

  it("por nome, código ou cidade, sem ligar para acentos", () => {
    expect(ids("carnaval")).toEqual(["a"]);
    expect(ids("ssa")).toEqual(["a"]);
    expect(ids("sao paulo")).toEqual(["b"]);
    expect(ids("rio")).toEqual(["a", "b"]);
    expect(ids("Rio de Janeiro")).toEqual(["a", "b"]);
    expect(ids("")).toEqual(["a", "b"]);
  });

  it("pelo nome inteiro da cidade do aeroporto", () => {
    const gru = [item({ origem: "GRU", destino: "SSA" })];
    for (const q of ["guarulhos", "são paulo", "gru"])
      expect(filtrar(gru, { ver: null, q })).toHaveLength(1);
  });

  it("junto com a faixa", () => {
    const lista = [item({ id: "a", tipo: "alvo" }), item({ id: "b", tipo: "falhou" })];
    expect(filtrar(lista, { ver: "parado", q: "" }).map((i) => i.id)).toEqual(["b"]);
  });
});

describe("por rota", () => {
  it("a rota com mais monitores primeiro; dentro dela, o mais perto do alvo", () => {
    const rotas = porRota([
      item({ id: "ssa", destino: "SSA", origem: "GIG" }),
      item({ id: "longe", precoCents: 40000 }),
      item({ id: "falhou", tipo: "falhou", precoCents: null }),
      item({ id: "novo", tipo: "sem-checagem", precoCents: null }),
      item({ id: "colado", precoCents: 26000 }),
    ]);
    expect(rotas.map((r) => [r.titulo, r.itens.map((i) => i.id)])).toEqual([
      ["Rio → São Paulo", ["colado", "longe", "novo", "falhou"]],
      ["Rio → Salvador", ["ssa"]],
    ]);
    expect(rotas[0].menorCents).toBe(26000);
  });

  it("SDU e GIG são a mesma cidade: uma rota só", () => {
    expect(porRota([item({}), item({ origem: "GIG" })])).toHaveLength(1);
  });

  it("alvos diferentes: vale a proporção, não a diferença em reais", () => {
    const [r] = porRota([
      item({ id: "caro", precoCents: 110000, alvoCents: 100000 }),
      item({ id: "barato", precoCents: 18000, alvoCents: 10000 }),
    ]);
    expect(r.itens.map((i) => i.id)).toEqual(["caro", "barato"]);
  });
});

describe("por data", () => {
  it("em ordem de data, por mês; no mesmo dia e rota, só o mais barato", () => {
    const meses = porData([
      dia({ data: "2027-02-01" }),
      dia({ data: "2027-01-18", precoCents: 26000, monitorId: "b" }),
      dia({ data: "2027-01-18", precoCents: 24000, monitorId: "a" }),
      dia({ data: "2027-01-18", origem: "CGH", destino: "SDU", hora: "19:00" }),
    ]);
    expect(meses.map((m) => [m.titulo, m.dias.map((d) => `${d.data} ${d.monitorId}`)])).toEqual([
      ["Janeiro de 2027", ["2027-01-18 a", "2027-01-18 m"]],
      ["Fevereiro de 2027", ["2027-02-01 m"]],
    ]);
  });
});

describe("por data, com alvos diferentes no mesmo dia", () => {
  const unico = (...dias: PrecoDeUmDia[]) => {
    const [mes] = porData(dias);
    expect(mes.dias).toHaveLength(1);
    return mes.dias[0];
  };

  it("mesmo preço: vale o monitor que está no alvo, em qualquer ordem", () => {
    const acima = dia({ monitorId: "a", precoCents: 25000, tipo: "acima" });
    const alvo = dia({ monitorId: "b", precoCents: 25000, tipo: "alvo" });
    expect(unico(acima, alvo)).toMatchObject({ monitorId: "b", tipo: "alvo" });
    expect(unico(alvo, acima)).toMatchObject({ monitorId: "b", tipo: "alvo" });
  });

  it("o mais barato está acima do seu alvo, mas outro monitor está no alvo: o dia está no alvo", () => {
    const barato = dia({ monitorId: "a", precoCents: 21000, tipo: "acima" });
    const alvo = dia({ monitorId: "b", precoCents: 21500, tipo: "alvo" });
    for (const d of [unico(barato, alvo), unico(alvo, barato)])
      expect(d).toMatchObject({ monitorId: "a", precoCents: 21000, tipo: "alvo" });
  });
});

describe("preço comparado com o alvo", () => {
  it("em palavras curtas", () => {
    const dito = (preco: number) => comparado(preco, 25000).replace(/\s/g, " ");
    expect(dito(23900)).toBe("R$ 11 abaixo do alvo");
    expect(dito(25000)).toBe("igual ao alvo");
    expect(dito(26450)).toBe("R$ 15 acima do alvo");
    expect(dito(25010)).toBe("R$ 1 acima do alvo");
  });
});

describe("título do monitor na lista", () => {
  const datas = (...r: [string, string][]) => ({
    kind: "dates" as const,
    ranges: r.map(([start, end]) => ({ start, end, from: "00:00", to: "23:59" })),
  });

  it("o nome, quando há; sem nome, a data de que se trata", () => {
    expect(tituloDe("Carnaval", datas(["2027-01-07", "2027-01-07"]))).toBe("Carnaval");
    expect(tituloDe(null, datas(["2027-01-07", "2027-01-07"]))).toBe("qui 07/01");
    expect(tituloDe("", datas(["2027-01-07", "2027-01-10"]))).toBe("qui 07/01 a dom 10/01");
    expect(tituloDe(null, datas(["2027-01-07", "2027-01-07"], ["2027-02-01", "2027-02-01"]))).toBe(
      "qui 07/01 e mais 1 data",
    );
  });

  it("toda semana: os dias", () => {
    const slot = (weekday: number) => ({ weekday, from: "05:00", to: "08:00" });
    expect(tituloDe(null, { kind: "weekly", slots: [slot(0), slot(1)] })).toBe(
      "Toda semana: domingo e segunda",
    );
  });
});
