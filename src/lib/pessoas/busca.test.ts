import { describe, expect, it } from "vitest";
import { expandRule } from "@/lib/prices/rule";
import {
  aeroportoDigitado,
  daBuscaParaOFormulario,
  lerBusca,
  linhaDaBusca,
  porPessoa,
  type FormularioDaBusca,
} from "./busca";

// Os 14 exemplos aprovados pelo dono em 27/12/2026 ("Construir com aba própria"):
// https://claude.ai/artifact/GhjccY2GkCiY92XJCfF3cs. Os que dependem do agendador estão em
// tests/integracao/pessoas.test.ts.
const HOJE = "2026-12-27";
const MAE: FormularioDaBusca = {
  para: "Mãe",
  de: "SDU",
  ate: "SSA",
  ida: "2027-02-12",
  volta: "2027-02-17",
  varia: "0",
  teto: "450",
  conexao: false,
};
const ler = (over: Partial<FormularioDaBusca> = {}, nomes: string[] = []) =>
  lerBusca({ ...MAE, ...over }, { hoje: HOJE, nomes });
const certa = (over: Partial<FormularioDaBusca> = {}, nomes: string[] = []) => {
  const r = ler(over, nomes);
  if (!r.ok) throw new Error(r.erro);
  return r;
};
const erro = (over: Partial<FormularioDaBusca>) => {
  const r = ler(over);
  return r.ok ? null : r.erro;
};
const datas = (over: Partial<FormularioDaBusca>) =>
  certa(over).trechos.map((t) =>
    expandRule(t.rule, { today: HOJE, horizonWeeks: t.horizon_weeks }).map((d) => d.date),
  );

describe("nova busca", () => {
  it("exemplo 1: a ida e a volta são duas buscas, com o mesmo nome e o mesmo teto", () => {
    const { para, trechos } = certa();
    expect(para).toBe("Mãe");
    expect(trechos.map((t) => [t.origin, t.destination, t.target_cents, t.margin_cents])).toEqual([
      ["SDU", "SSA", 45000, 0],
      ["SSA", "SDU", 45000, 0],
    ]);
    expect(datas({})).toEqual([["2027-02-12"], ["2027-02-17"]]);
  });

  it("a volta é opcional", () => expect(datas({ volta: "" })).toEqual([["2027-02-12"]]));

  it("exemplo 2: de 10 a 14/02, o app olha os cinco dias", () => {
    expect(datas({ varia: "2", volta: "" })).toEqual([
      ["2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13", "2027-02-14"],
    ]);
  });

  it("exemplo 13: todas usam a fonte grátis, uma vez por dia", () => {
    for (const t of certa().trechos)
      expect([t.provider, t.frequency, t.active]).toEqual(["travelpayouts", "daily", true]);
  });

  it("o nome já usado vale com a escrita de antes", () => {
    expect(certa({ para: "  mãe " }, ["Mãe"]).para).toBe("Mãe");
    expect(certa({ para: "Tia   Rosa" }).para).toBe("Tia Rosa");
  });

  it("recusa o que não dá para entender, dizendo o que houve", () => {
    expect(erro({ para: " " })).toMatch(/para quem/i);
    expect(erro({ para: "x".repeat(41) })).toMatch(/40/);
    expect(erro({ ate: "SDU" })).toMatch(/iguais/);
    expect(erro({ ida: "2027-02-30" })).toMatch(/ida/);
    expect(erro({ ida: HOJE, volta: "" })).toMatch(/amanhã/);
    expect(erro({ ida: "2028-02-12", volta: "" })).toMatch(/um ano/);
    expect(erro({ volta: "2027-02-11" })).toMatch(/volta/);
    expect(erro({ volta: "2028-02-11" })).toMatch(/um ano/);
    expect(erro({ varia: "9" })).toMatch(/variar/);
    expect(erro({ teto: "" })).toMatch(/quanto/);
    expect(erro({ teto: "0" })).toMatch(/quanto/);
    expect(erro({ teto: "abc" })).toMatch(/quanto/);
  });

  it("editar mostra os mesmos dias e o mesmo teto que foram gravados", () => {
    const [ida] = certa({ varia: "2", teto: "450,50", conexao: true }).trechos;
    expect(daBuscaParaOFormulario({ ...ida, para: "Mãe" })).toEqual({
      ...MAE,
      volta: "",
      varia: "2",
      teto: "450,50",
      conexao: true,
    });
  });
});

describe("aeroporto digitado", () => {
  it.each([
    ["sdu", "SDU"],
    ["Salvador", "SSA"],
    ["salvador (ssa)", "SSA"],
    ["Maceió", "MCZ"],
    ["LIS", "LIS"],
  ])("%s é %s", (texto, iata) => expect(aeroportoDigitado(texto)).toEqual({ iata }));

  it("cidade com mais de um aeroporto pergunta qual, Guarulhos junto com São Paulo", () => {
    const rio = aeroportoDigitado("Rio");
    expect("erro" in rio && rio.erro).toMatch(/GIG.*SDU|SDU.*GIG/);
    const sp = aeroportoDigitado("sao paulo");
    expect("erro" in sp && sp.erro).toMatch(/CGH/);
    expect("erro" in sp && sp.erro).toMatch(/GRU/);
  });

  it("o que não conhece é recusado", () => {
    for (const t of ["ZZZ", "", "Xangrilá do Norte"])
      expect(aeroportoDigitado(t)).toHaveProperty("erro");
  });
});

describe("linha na aba", () => {
  const busca = (over: object = {}) => ({
    ...certa().trechos[0],
    active: true,
    comprada_em: null,
    last_error: null,
    ...over,
  });
  const preco = (cents: number) => ({
    cents,
    data: "2027-02-12",
    hora: "09:40",
    companhia: "G3",
  });
  const NB = "\u00a0";

  it("exemplo 4: dentro do teto", () => {
    expect(linhaDaBusca({ busca: busca(), preco: preco(43000), hoje: HOJE })).toEqual({
      titulo: "Rio → Salvador",
      quando: "sex 12/02 às 09:40, Gol",
      estado: { tipo: "dentro", texto: "Dentro do teto" },
      preco: `R$${NB}430`,
    });
    expect(linhaDaBusca({ busca: busca(), preco: preco(45000), hoje: HOJE }).estado.tipo).toBe(
      "dentro",
    );
  });

  it("exemplo 5: acima do teto, diz quanto passa", () => {
    const l = linhaDaBusca({ busca: busca(), preco: preco(47000), hoje: HOJE });
    expect(l.estado).toEqual({ tipo: "acima", texto: `R$${NB}20 acima do teto` });
  });

  it("sem preço, mostra os dias que olha", () => {
    const l = linhaDaBusca({ busca: busca(), preco: null, hoje: HOJE });
    expect([l.quando, l.estado.texto, l.preco]).toEqual(["sex 12/02", "Ainda sem preço", null]);
    const varios = busca({ rule: certa({ varia: "2" }).trechos[0].rule });
    expect(linhaDaBusca({ busca: varios, preco: null, hoje: HOJE }).quando).toBe(
      "de 10 a 14/02, o dia mais barato",
    );
  });

  it("a busca que falhou não parece preço alto nem falta de preço", () => {
    const l = linhaDaBusca({ busca: busca({ last_error: "x" }), preco: null, hoje: HOJE });
    expect(l.estado).toEqual({ tipo: "falhou", texto: "A última busca falhou" });
  });

  it("exemplos 11 e 12: comprada ou com a data no passado, está encerrada e sem preço", () => {
    const comprada = busca({ active: false, comprada_em: "2027-01-02T12:00:00Z" });
    expect(linhaDaBusca({ busca: comprada, preco: preco(43000), hoje: HOJE })).toMatchObject({
      estado: { tipo: "encerrada", texto: "Comprada" },
      preco: null,
    });
    // A limpeza do dia ainda não passou: a busca segue ligada no banco, mas já acabou.
    const l = linhaDaBusca({ busca: busca(), preco: preco(43000), hoje: "2027-02-13" });
    expect(l.estado).toEqual({ tipo: "encerrada", texto: "A data passou" });
  });

  it("junta por pessoa, na ordem em que apareceram, e separa as encerradas", () => {
    const b = (id: string, para: string, tipo: string) => ({
      id,
      para,
      linha: { estado: { tipo } },
    });
    const r = porPessoa([
      b("1", "Mãe", "acima"),
      b("2", "Pedro", "sem-preco"),
      b("3", "Mãe", "dentro"),
      b("4", "Pedro", "encerrada"),
    ]);
    expect(r.pessoas.map((p) => [p.para, p.buscas.map((x) => x.id)])).toEqual([
      ["Mãe", ["1", "3"]],
      ["Pedro", ["2"]],
    ]);
    expect(r.encerradas.map((x) => x.id)).toEqual(["4"]);
  });
});
