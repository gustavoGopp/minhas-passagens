import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { cenario, codigoDa, monitor, MONITORES, semanaDo } from "./avaliacao/cenario";
import { pedido, type PedidoCurto } from "./avaliacao/ia-ensaiada";
import { paraOModelo, type Contexto } from "./contexto";
import { horaClara } from "./datas-da-frase";
import { mostrar } from "./mostrar";
import { decidirPedidos } from "./plano";
import { planoEmLinhas } from "./plano-tipos";

// Os exemplos 1 a 9 da tabela aprovada pelo dono em 25/12/2026
// (https://claude.ai/artifact/KKf1FGgS2JYxHYnzpySfWQ), com a pessoa inventada da prova: mora
// no Rio, hoje é sexta, 25/12/2026.
const ESPACO_DURO = /\u00a0/g;
function pedir(c: Contexto, frase: string, ...pedidos: PedidoCurto[]) {
  const { decisao } = decidirPedidos(frase, pedidos.map(pedido), c);
  const linhas =
    decisao.tipo === "plano" ? planoEmLinhas(decisao).map((l) => l.replace(ESPACO_DURO, " ")) : [];
  return { d: decisao, linhas, texto: linhas.join("\n") };
}
const plano = (r: ReturnType<typeof pedir>) => {
  if (r.d.tipo !== "plano") throw new Error(`não é plano: ${JSON.stringify(r.d)}`);
  return r.d;
};
const s = (c: Contexto, dia: string) => semanaDo(c, dia);
const comAlvo = (cents: number, i = 0) => ({
  ...MONITORES[i],
  target_cents: cents,
  margin_cents: 1000,
});

describe("exemplos 1 e 2: não viajo em várias semanas", () => {
  const frase = "não viajo nas três últimas semanas de janeiro";
  const semanas = (c: Contexto) => ["2027-01-10", "2027-01-17", "2027-01-24"].map((d) => s(c, d));
  it("1: nada comprado, um item por semana, com as datas", () => {
    const c = cenario({
      semCompras: [
        "ida-11-01",
        "volta-14-01",
        "ida-24-01",
        "volta-28-01-latam",
        "volta-28-01-azul",
      ],
    });
    const r = pedir(c, frase, { acao: "nao_viajo", semanas: semanas(c) });
    expect(plano(r).texto).toBe("Posso fazer isto:");
    expect(r.linhas).toEqual([
      "Não viajo, 10 a 16/01. Ida e volta",
      "Não viajo, 17 a 23/01. Ida e volta",
      "Não viajo, 24 a 30/01. Ida e volta",
    ]);
    expect(plano(r).itens[0].faz).toEqual({
      tipo: "nao_viajo",
      semana: "2027-01-10",
      quais: ["ida", "volta"],
    });
  });
  it("2: a volta já comprada entra como “não vou usar”", () => {
    const c = cenario({
      semCompras: ["ida-11-01", "volta-14-01", "ida-24-01", "volta-28-01-azul"],
    });
    const r = pedir(c, frase, { acao: "nao_viajo", semanas: semanas(c) });
    expect(r.linhas).toEqual([
      "Não viajo, 10 a 16/01. Ida e volta",
      "Não viajo, 17 a 23/01. Ida e volta",
      "Não viajo, 24 a 30/01. Só a ida: a volta já está comprada",
      "Não vou usar a volta de qui 28/01. LATAM, 19:00, já paga (R$ 260)",
    ]);
    expect(plano(r).itens[3].faz).toEqual({
      tipo: "uso",
      flightId: "volta-28-01-latam",
      valor: "nao_viajo",
    });
  });
  it("2: uma semana só, com tudo comprado, também espera o toque", () => {
    const c = cenario();
    const r = pedir(c, "não viajo na semana do dia 11 de janeiro", {
      acao: "nao_viajo",
      semanas: [s(c, "2027-01-11")],
    });
    expect(plano(r).itens.map((i) => i.titulo)).toEqual([
      "Não vou usar a ida de seg 11/01",
      "Não vou usar a volta de qui 14/01",
    ]);
  });
  it("só um trecho, quando é isso que ela pede", () => {
    const c = cenario();
    const r = pedir(c, "não vou pra são paulo dia 14 de fevereiro nem volto na semana do dia 21", {
      acao: "nao_viajo",
      semanas: [`${s(c, "2027-02-14")}.ida`, `${s(c, "2027-02-21")}.volta`],
    });
    expect(r.linhas.slice(0, 2)).toEqual([
      "Não viajo, 14 a 20/02. Só a ida",
      "Não viajo, 21 a 27/02. Só a volta",
    ]);
  });
  it("o que ela tirou do pedido não entra", () => {
    const c = cenario();
    const r = pedir(c, "não viajo em fevereiro menos na semana do dia 21", {
      acao: "nao_viajo",
      semanas: ["2027-02-07", "2027-02-14", "2027-02-21"].map((d) => s(c, d)),
    });
    expect(r.texto).toContain("Não viajo, 14 a 20/02");
    expect(r.texto).not.toContain("21 a 27/02");
  });
});

describe("exemplo 3: ligar monitor em datas", () => {
  it("lista cada dia de ônibus, com horário, alvo e margem do monitor de toda semana", () => {
    const c = cenario({ monitores: [comAlvo(25000), comAlvo(25000, 1)] });
    const r = pedir(c, "liga monitor nas datas de janeiro em que vou de ônibus", {
      acao: "ligar_monitor",
      viagens: [codigoDa(c, "volta-14-01")],
    });
    // A IA esqueceu o dia 24: quem lista os dias de ônibus é o app.
    expect(r.linhas).toEqual([
      "Vigiar a volta de qui 14/01. Você tem ônibus. A partir de 18:00. Avisa até R$ 260. R$ 250",
      "Vigiar a ida de dom 24/01. Você tem ônibus. A partir de 12:00. Avisa até R$ 260. R$ 250",
    ]);
    expect(plano(r).itens[0].faz).toEqual({
      tipo: "monitorar",
      qual: "volta",
      cents: 25000,
      dias: [{ dia: "2027-01-14", from: "18:00", to: "23:59" }],
    });
  });
  it("data que outro monitor de datas já vigia não é criada de novo", () => {
    const deDatas = monitor("datas", {
      ...PONTE_AEREA.spRio,
      rule: {
        kind: "dates",
        ranges: [{ start: "2027-01-14", end: "2027-01-15", from: "00:00", to: "23:59" }],
      },
    });
    const c = cenario({ monitores: [...MONITORES, deDatas] });
    const r = pedir(c, "liga monitor nas datas de janeiro em que vou de ônibus", {
      acao: "ligar_monitor",
    });
    expect(plano(r).itens.map((i) => i.titulo)).toEqual(["Vigiar a ida de dom 24/01"]);
    expect(plano(r).fora).toEqual([{ titulo: "Volta de qui 14/01", detalhe: "já vigiada" }]);
  });
  it("o que falta, menos o fim de semana que ela tirou", () => {
    const c = cenario();
    const r = pedir(
      c,
      "monitora o que falta de fevereiro e março menos o fim de semana do casamento dia quatorze de março",
      {
        acao: "ligar_monitor",
        semanas: ["2027-02-14", "2027-02-21", "2027-02-28", "2027-03-07", "2027-03-14"].map((d) =>
          s(c, d),
        ),
      },
    );
    expect(r.texto).toContain("Vigiar a ida de 14 ou 15/02");
    expect(r.texto).toContain("Vigiar a volta de 18 ou 19/02");
    expect(r.texto).not.toMatch(/1[1-5](,| ou)? ?1?\d?\/03/);
  });
  it.each([
    ["liga monitor pra semana do dia 21", ["2027-01-17"]],
    ["vigia as passagens do fim de semana do dia 23 de janeiro", ["2027-01-17"]],
  ])("%s: vale para os trechos em volta do dia dito", (frase, dias) => {
    const c = cenario();
    const r = pedir(c, frase, { acao: "ligar_monitor", semanas: dias.map((d) => s(c, d)) });
    expect(r.texto).toContain("Vigiar a volta de 21 ou 22/01");
  });
  it("trecho que já tem voo não ganha monitor", () => {
    const c = cenario();
    const r = pedir(c, "liga monitor na semana do dia 4 de janeiro", {
      acao: "ligar_monitor",
      semanas: [s(c, "2027-01-04")],
    });
    expect(r.d.tipo).toBe("resposta");
  });
});

describe("o que a auditoria achou", () => {
  it("“vou jogar fora a volta do dia 7”: “fora” não tira a data, e o voo errado não entra", () => {
    const c = cenario();
    const r = pedir(c, "vou jogar fora a volta do dia 7 de janeiro", {
      acao: "nao_vou_usar",
      viagens: [codigoDa(c, "ida-15-03")],
    });
    expect(r.d.tipo).toBe("pergunta");
    const duas = pedir(c, "vou jogar fora a volta do dia 28 de janeiro", {
      acao: "nao_vou_usar",
      viagens: [codigoDa(c, "volta-28-01-latam")],
    });
    expect(plano(duas).duvidas).toHaveLength(1);
  });
  it("pedido que a IA esqueceu aparece, num cartão só ou num plano só de alvos", () => {
    const c = cenario();
    const um = pedir(c, "cancelei a ida do dia 11 e não viajo na semana do dia 17", {
      acao: "cancelei",
      viagens: [codigoDa(c, "ida-11-01")],
    });
    expect(um.d.tipo).toBe("confirmar-cancelamento");
    expect(JSON.stringify(um.d)).toContain("Você falou também de dia 17");
    const alvos = pedir(c, "baixa o teto para 250 em todos e não viajo na semana do dia 17", {
      acao: "preco_alvo",
      monitores: ["m1", "m2"],
      valor: 250,
    });
    expect(alvos.texto).toContain("Você falou também de dia 17");
  });
  it("três semanas ditas e duas achadas: o cartão avisa", () => {
    const c = cenario();
    const achou = (...dias: string[]) =>
      pedir(c, "não viajo nas três últimas semanas de janeiro", {
        acao: "nao_viajo",
        semanas: dias.map((d) => s(c, d)),
      }).texto;
    expect(achou("2027-01-17", "2027-01-24")).toContain("Você falou em 3 semanas e eu achei 2");
    expect(achou("2027-01-10", "2027-01-17", "2027-01-24")).not.toContain("Você falou em");
  });
  it("“todas as voltas” não mexe nas idas", () => {
    const c = cenario();
    const r = pedir(c, "baixa o teto de todas as voltas para 250", {
      acao: "preco_alvo",
      monitores: ["m2"],
      valor: 250,
    });
    expect(JSON.stringify(r.d)).not.toContain("monitor-ida");
    expect(JSON.stringify(r.d)).toContain("monitor-volta");
  });
  it("baixar o alvo e ligar monitor: o cartão já mostra o alvo novo nos dois", () => {
    const c = cenario();
    const r = pedir(
      c,
      "baixa o teto para 250 em todos e liga monitor nos dias de ônibus de janeiro",
      {
        acao: "preco_alvo",
        palavras: "baixa o teto para 250 em todos",
        monitores: ["m1", "m2"],
        valor: 250,
      },
      { acao: "ligar_monitor", palavras: "liga monitor nos dias de ônibus de janeiro" },
    );
    const vigiar = plano(r).itens.filter((i) => i.faz.tipo === "monitorar");
    expect(vigiar).toHaveLength(2);
    for (const i of vigiar) expect(i.faz).toMatchObject({ cents: 25000 });
  });
  it("cancelei a volta e não viajo na semana: a volta cancelada entra no “não viajo”", () => {
    const c = cenario();
    const r = pedir(
      c,
      "cancelei a volta do dia 14 e não viajo na semana do dia 11",
      {
        acao: "cancelei",
        palavras: "cancelei a volta do dia 14",
        viagens: [codigoDa(c, "volta-14-01")],
      },
      {
        acao: "nao_viajo",
        palavras: "não viajo na semana do dia 11",
        semanas: [s(c, "2027-01-11")],
      },
    );
    const itens = plano(r).itens.map((i) => i.titulo);
    expect(itens).toContain("Não viajo, 10 a 16/01");
    expect(itens).toContain("Não vou usar a ida de seg 11/01");
    expect(itens).not.toContain("Não vou usar a volta de qui 14/01");
  });
  it("ônibus que ela não vai usar não ganha monitor", () => {
    const c = cenario({ semUso: { "volta-14-01": "nao_viajo" } });
    const r = pedir(c, "liga monitor nas datas de janeiro em que vou de ônibus", {
      acao: "ligar_monitor",
    });
    expect(plano(r).itens.map((i) => i.titulo)).toEqual(["Vigiar a ida de dom 24/01"]);
  });
  it("“menos a volta do dia 21” deixa a ida", () => {
    const c = cenario();
    const r = pedir(c, "não viajo nas semanas de janeiro menos a volta do dia 21", {
      acao: "nao_viajo",
      semanas: [s(c, "2027-01-17"), s(c, "2027-01-24")],
    });
    expect(plano(r).itens[0]).toMatchObject({
      titulo: "Não viajo, 17 a 23/01",
      faz: { quais: ["ida"] },
    });
  });
});

describe("o mês dito numa data só", () => {
  it("“dia 17 nem dia 7 de fevereiro”: o 17 é antes; a semana de feriado diz que não há o que marcar", () => {
    const c = cenario();
    const r = pedir(c, "não viajo na semana do dia 17 nem na do dia 7 de fevereiro", {
      acao: "nao_viajo",
      semanas: [s(c, "2027-01-17"), s(c, "2027-02-07")],
    });
    expect(plano(r).itens.map((i) => i.titulo)).toEqual(["Não viajo, 17 a 23/01"]);
    expect(r.texto).toContain("Nada a marcar na semana de 07/02 a 13/02.");
  });
  it("“dia 14 e dia 21 de fevereiro”: os dois são de fevereiro", () => {
    const c = cenario();
    const r = pedir(c, "não viajo na semana do dia 14 nem na do dia 21 de fevereiro", {
      acao: "nao_viajo",
      semanas: [s(c, "2027-01-14"), s(c, "2027-02-21")],
    });
    expect(r.texto).not.toContain("16/01");
  });
});

describe("a passagem que ela não vai usar, para a IA e na resposta", () => {
  it("vai marcada para a IA, e o cartão diz", () => {
    const c = cenario({ semUso: { "ida-15-03": "nao_viajo" } });
    const i = c.viagens.findIndex((f) => f.id === "ida-15-03");
    expect(paraOModelo(c).viagens[i]).toMatchObject({ nao_vai_usar: true });
    expect(paraOModelo(c).viagens[0]).not.toHaveProperty("nao_vai_usar");
    const { blocos } = mostrar([`v${i + 1}`], c, [], "tenho passagem dia 15 de março?");
    expect(JSON.stringify(blocos)).toContain("Você não vai usar");
  });
});

describe("exemplo 4: o teto de todos", () => {
  it("de quanto para quanto, com a margem de antes; quem já está no valor fica fora", () => {
    const c = cenario({
      monitores: [comAlvo(28000), comAlvo(30000, 1), { ...comAlvo(25000), id: "ja" }],
    });
    // A IA apontou um só: "todos" é do app.
    const r = pedir(c, "baixa o teto para R$ 250 em todos", {
      acao: "preco_alvo",
      monitores: ["m1"],
      valor: 250,
    });
    expect(r.linhas.slice(0, 2)).toEqual([
      expect.stringMatching(/^Baixar o alvo da ida.*De R\$ 280\. Avisa até R\$ 260\. R\$ 250$/),
      expect.stringMatching(/^Baixar o alvo da volta.*De R\$ 300\. Avisa até R\$ 260\. R\$ 250$/),
    ]);
    expect(plano(r).itens).toHaveLength(2);
    expect(plano(r).itens[0].faz).toEqual({ tipo: "alvo", id: "monitor-ida", cents: 25000 });
  });
  it("todos já no valor: diz isso e não oferece nada", () => {
    const c = cenario({ monitores: [comAlvo(25000), comAlvo(25000, 1)] });
    const r = pedir(c, "baixa o teto para R$ 250 em todos", {
      acao: "preco_alvo",
      monitores: ["m1", "m2"],
      valor: 250,
    });
    expect(r.d).toMatchObject({ tipo: "resposta", texto: expect.stringMatching(/já/i) });
  });
});

it("exemplo 6: mais de 12 itens mostra os 12 primeiros por data e quantos ficaram de fora", () => {
  const c = cenario();
  const r = pedir(c, "não viajo em nenhuma semana", {
    acao: "nao_viajo",
    semanas: c.semanas!.map((_, i) => `s${i + 1}`),
  });
  const { itens } = plano(r);
  expect(itens).toHaveLength(12);
  expect(itens.slice(1, 3).map((i) => i.titulo)).toEqual([
    "Não vou usar a ida de dom 27/12",
    "Não vou usar a volta de qua 30/12",
  ]);
  expect(r.texto).toMatch(/Ficaram \d+ de fora/);
});

describe("exemplo 7: o que grava na hora", () => {
  const naHora = (frase: string, ...p: PedidoCurto[]) => pedir(cenario(), frase, ...p).d.tipo;
  const c = cenario();
  const semana: PedidoCurto = { acao: "nao_viajo", semanas: [s(c, "2027-01-17")] };
  it("um “não viajo” ou um check-in claro; dois itens esperam o toque", () => {
    const check: PedidoCurto = { acao: "checkin_feito", viagens: ["v1"] };
    expect(naHora("não viajo na semana do dia 17", semana)).toBe("marcar");
    expect(naHora("já fiz o check-in", check)).toBe("checkin");
    expect(
      naHora(
        "já fiz o check-in e não viajo na semana do dia 17",
        { ...check, palavras: "já fiz o check-in" },
        { ...semana, palavras: "não viajo na semana do dia 17" },
      ),
    ).toBe("plano");
  });
  it("o mesmo pedido duas vezes é um só", () => {
    const { d } = pedir(c, "não viajo na semana do dia 17", semana, semana);
    expect(d).toMatchObject({ tipo: "plano", itens: [{ titulo: "Não viajo, 17 a 23/01" }] });
  });
  it("“não vou usar” sempre espera", () => {
    const uso: PedidoCurto = { acao: "nao_vou_usar", viagens: [codigoDa(c, "ida-15-03")] };
    expect(naHora("não vou usar a passagem do dia 15 de março", uso)).toBe("plano");
  });
});

describe("exemplo 8: duas voltas no mesmo dia", () => {
  const c = cenario();
  const [LATAM, AZUL] = [codigoDa(c, "volta-28-01-latam"), codigoDa(c, "volta-28-01-azul")];
  it("pergunta qual, mesmo que a IA tenha escolhido uma", () => {
    for (const viagens of [[LATAM, AZUL], [LATAM], []]) {
      const r = pedir(c, "não vou usar a volta do dia 28 de janeiro", {
        acao: "nao_vou_usar",
        viagens,
      });
      expect(plano(r).itens).toEqual([]);
      expect(r.linhas).toEqual([
        "Qual volta de 28/01 você não vai usar? 19:00, LATAM, R$ 260; ou 21:00, Azul, R$ 246",
      ]);
    }
  });
  it("com a companhia dita, é uma só", () => {
    const r = pedir(c, "não vou usar a volta da azul do dia 28 de janeiro", {
      acao: "nao_vou_usar",
      viagens: [LATAM, AZUL],
    });
    expect(plano(r).itens.map((i) => i.detalhe)).toEqual(["Azul, 21:00, já paga (R$\u00a0246)"]);
  });
  it("“as duas” são as duas", () => {
    const r = pedir(c, "não vou usar nenhuma das duas voltas do dia 28 de janeiro", {
      acao: "nao_vou_usar",
      viagens: [LATAM, AZUL],
    });
    expect(plano(r).itens).toHaveLength(2);
    expect(plano(r).duvidas).toEqual([]);
  });
  it("o resto do plano não espera", () => {
    const r = pedir(
      c,
      "não vou usar a volta do dia 28 de janeiro e não viajo na semana do dia 17",
      {
        acao: "nao_vou_usar",
        viagens: [LATAM],
        palavras: "não vou usar a volta do dia 28 de janeiro",
      },
      {
        acao: "nao_viajo",
        semanas: [s(c, "2027-01-17")],
        palavras: "não viajo na semana do dia 17",
      },
    );
    expect(plano(r).itens.map((i) => i.titulo)).toEqual(["Não viajo, 17 a 23/01"]);
    expect(plano(r).itens[0].detalhe).toBe("Ida e volta");
    expect(plano(r).duvidas).toHaveLength(1);
  });
});

describe("exemplo 9: o que ele não faz", () => {
  const c = cenario();
  it("faz o que pode e deixa o caminho da compra", () => {
    const r = pedir(
      c,
      "liga monitor nos dias de ônibus de janeiro e compra a de sexta dia 22",
      { acao: "ligar_monitor", palavras: "liga monitor nos dias de ônibus de janeiro" },
      {
        acao: "nao_faco",
        proibido: "comprar",
        semanas: [`${s(c, "2027-01-17")}.volta`],
        palavras: "compra a de sexta dia 22",
      },
    );
    expect(plano(r).itens).toHaveLength(2);
    expect(r.texto).toMatch(
      /Comprar é com você\. O caminho está aqui:\nVolta: falta comprar, 21 ou 22\/01/,
    );
  });
  it("sozinho, recusa sem botão", () => {
    for (const proibido of ["comprar", "pagar", "apagar", "cancelar", "outro"] as const) {
      const { d } = pedir(c, "faz isso", { acao: "nao_faco", proibido });
      expect(d.tipo).toBe("resposta");
      expect(JSON.stringify(d)).toMatch(/não faço|com você/i);
    }
  });
  it("trecho de outro dia não vira caminho de compra", () => {
    const { d } = pedir(c, "compra a volta do dia 25 de fevereiro", {
      acao: "nao_faco",
      proibido: "comprar",
      semanas: [`${s(c, "2027-01-17")}.volta`],
    });
    expect(JSON.stringify(d)).not.toContain("22/01");
  });
});

describe("exemplos 16 a 20: não vou usar, na conversa", () => {
  it("17: “vou de avião” volta a cobrar o trecho; sem dizer, é não viajo", () => {
    const c = cenario();
    const v = [codigoDa(c, "volta-14-01")];
    const outro = pedir(c, "não vou usar o ônibus do dia 14, vou de avião", {
      acao: "nao_vou_usar",
      viagens: v,
      de_outro_jeito: true,
    });
    expect(plano(outro).itens[0]).toMatchObject({
      detalhe: expect.stringMatching(/falta comprar/),
      faz: { valor: "outro_jeito" },
    });
    // A IA disse que vai de outro jeito, mas a frase não.
    const nao = pedir(c, "não vou usar o ônibus do dia 14", {
      acao: "nao_vou_usar",
      viagens: v,
      de_outro_jeito: true,
    });
    expect(plano(nao).itens[0].faz).toMatchObject({ valor: "nao_viajo" });
  });
  it("19: ônibus lembra de cancelar", () => {
    const c = cenario();
    const r = pedir(c, "não vou usar o ônibus do dia 14", {
      acao: "nao_vou_usar",
      viagens: [codigoDa(c, "volta-14-01")],
    });
    expect(r.texto).toMatch(/Cancele o ônibus com quem vendeu/);
  });
  it("20: “vou usar, sim” tira a marca e avisa se já há outra", () => {
    const c = cenario({ semUso: { "volta-28-01-latam": "outro_jeito" } });
    const r = pedir(c, "vou usar sim a volta do dia 28 de janeiro", {
      acao: "vou_usar",
      viagens: [codigoDa(c, "volta-28-01-latam")],
    });
    expect(plano(r).itens).toEqual([
      expect.objectContaining({
        titulo: "Vou usar a volta de qui 28/01",
        faz: { tipo: "uso", flightId: "volta-28-01-latam", valor: null },
      }),
    ]);
    expect(r.texto).toMatch(/ficam duas/);
  });
  it("20: nada marcado, nada a desfazer", () => {
    const c = cenario();
    const { d } = pedir(c, "vou usar sim a volta do dia 28", { acao: "vou_usar" });
    expect(d.tipo).toBe("resposta");
  });
  it("sem dizer qual, ou de um dia sem passagem, pergunta", () => {
    const c = cenario();
    for (const frase of ["não vou usar uma passagem", "não vou usar a do dia 19 de janeiro"])
      expect(pedir(c, frase, { acao: "nao_vou_usar", viagens: [] }).d.tipo).toBe("pergunta");
    expect(
      pedir(c, "não vou usar a do dia 19 de janeiro", {
        acao: "nao_vou_usar",
        viagens: [codigoDa(c, "volta-14-01")],
      }).d.tipo,
    ).toBe("pergunta");
  });
});

describe("a IA esquece ou erra uma parte", () => {
  const c = cenario();
  it("data dita e não atendida aparece no cartão", () => {
    const r = pedir(
      c,
      "não viajo na semana do dia 17 de janeiro nem na do dia 14 de fevereiro e baixa os tetos pra 250",
      {
        acao: "nao_viajo",
        semanas: [s(c, "2027-01-17")],
        palavras: "não viajo na semana do dia 17 de janeiro",
      },
      { acao: "preco_alvo", monitores: ["m1"], valor: 250, palavras: "baixa os tetos pra 250" },
    );
    expect(plano(r).itens).toHaveLength(2);
    expect(r.texto).toMatch(/14\/02/);
  });
  it("semana que não é a dita não entra", () => {
    const r = pedir(
      c,
      "não viajo na semana do dia 17 e fiz o check-in",
      {
        acao: "nao_viajo",
        semanas: [s(c, "2027-02-14")],
        palavras: "não viajo na semana do dia 17",
      },
      { acao: "checkin_feito", viagens: ["v1"], palavras: "fiz o check-in" },
    );
    expect(plano(r).itens.map((i) => i.faz.tipo)).toEqual(["checkin"]);
    expect(r.texto).toMatch(/Faltou saber/);
  });
  it("palavras que não estão na frase não servem de prova", () => {
    const r = pedir(
      c,
      "não viajo na semana do dia 17 e fiz o check-in",
      {
        acao: "nao_viajo",
        semanas: [s(c, "2027-02-14")],
        palavras: "não viajo na semana do dia 14 de fevereiro",
      },
      { acao: "checkin_feito", viagens: ["v1"], palavras: "fiz o check-in" },
    );
    expect(plano(r).itens.map((i) => i.faz.tipo)).toEqual(["checkin"]);
  });
  it("cancelei uma, comprei outra: os dois no plano", () => {
    const r = pedir(
      c,
      "cancelei o ônibus do dia 14 e comprei azul pras 20h do dia 14 por 240 reais",
      {
        acao: "cancelei",
        viagens: [codigoDa(c, "volta-14-01")],
        palavras: "cancelei o ônibus do dia 14",
      },
      {
        acao: "comprei",
        companhia: "AD",
        valor: 240,
        comprados: [
          { origem: "CGH", destino: "SDU", partida: "2027-01-14T20:00", chegada: "", numero: "" },
        ],
        palavras: "comprei azul pras 20h do dia 14 por 240 reais",
      },
    );
    expect(
      plano(r)
        .itens.map((i) => i.titulo)
        .sort(),
    ).toEqual(["Marcar como cancelada a volta de qui 14/01", "Salvar a volta de qui 14/01"]);
  });
});

describe("cancelei uma e comprei outra, sem repetir o dia", () => {
  const trocar = (
    c: Contexto,
    compra: string,
    viagens: string[],
    acao: "cancelei" | "cancelaram_voo" = "cancelei",
  ) =>
    pedir(
      c,
      `cancelei o voo do dia onze e ${compra}`,
      { acao, viagens, palavras: "cancelei o voo do dia onze" },
      { acao: "comprei", companhia: "LA", valor: 210, palavras: compra },
    );
  it("vale o dia e o trecho da cancelada, e o cartão avisa", () => {
    const c = cenario();
    const r = trocar(c, "comprei latam pras nove e dez da manhã duzentos e dez reais", [
      codigoDa(c, "ida-11-01"),
    ]);
    expect(r.texto).toContain("Salvar a ida de seg 11/01. LATAM, 09:10");
    expect(r.texto).toContain("Usei o dia e o trecho da passagem cancelada: confira.");
    expect(r.texto).not.toContain("Faltou saber");
  });
  it.each([
    ["sem hora", "comprei latam por duzentos e dez reais"],
    ["com outro dia", "comprei latam pras nove e dez da manhã do dia doze"],
    ["hora que pode ser de manhã ou de noite", "comprei latam pras nove e dez"],
  ])("%s, o app pergunta", (_, compra) => {
    const c = cenario();
    const r = trocar(c, compra, [codigoDa(c, "ida-11-01")]);
    expect(r.texto).toContain("Faltou saber");
    expect(r.texto).not.toContain("Salvar");
  });
  it("sem saber qual foi cancelada, o app pergunta", () => {
    const c = cenario();
    const r = trocar(c, "comprei latam pras nove e dez da manhã", [
      codigoDa(c, "ida-11-01"),
      codigoDa(c, "volta-14-01"),
    ]);
    expect(r.texto).not.toContain("Salvar");
  });
});

describe("a hora falada, só quando é uma só", () => {
  it.each([
    ["pras nove e dez da manhã", "09:10"],
    ["pras oito da noite", "20:00"],
    ["às sete e meia da manhã", "07:30"],
    ["às 9:10 da manhã", "09:10"],
    ["às 7h30 da noite", "19:30"],
    ["às 20h", "20:00"],
    ["pras nove e dez", null],
    ["às 9h10", null],
    ["às doze da noite", null],
    ["por duzentos e dez reais", null],
    ["pras nove e quarenta e cinco da manhã", null],
  ])("%s → %s", (frase, hora) => expect(horaClara(frase)).toBe(hora));
});

it("“e agora” não é um pedido que o app não faz (visto na prova de 25/12)", () => {
  const { d } = pedir(
    cenario(),
    "a gol cancelou meu voo do dia onze e agora",
    { acao: "cancelaram_voo", companhia: "G3", palavras: "a gol cancelou meu voo do dia onze" },
    { acao: "nao_faco", palavras: "e agora" },
  );
  expect(d.tipo).toBe("pergunta");
  expect(JSON.stringify(d)).not.toContain("não faço");
});
