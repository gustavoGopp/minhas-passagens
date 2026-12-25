import { describe, expect, it, vi } from "vitest";
import { campo } from "../blocos";
import { mostrar } from "../mostrar";
import { cenario, codigoDa, semanaDo } from "./cenario";
import { corrigir, darNota, type Resposta } from "./corretor";
import { FRASES } from "./frases";
import { iaEnsaiada, registrar, type Lance } from "./ia-ensaiada";

vi.mock("server-only", () => ({}));
const { responder } = await import("../agente");

// As 40 frases com a melhor resposta que a IA poderia dar: prova que as consultas, os cartões
// e as travas deixam a resposta certa passar, sem gastar. A IA de verdade é em rodar.avaliacao.
const c = cenario();
const v = (id: string) => codigoDa(c, id);
const s = (dia: string) => semanaDo(c, dia);
const S17 = s("2027-01-17");
const faltas = (...dias: string[]) => dias.flatMap((d) => [`${s(d)}.ida`, `${s(d)}.volta`]);
const FEV = faltas("2027-02-14", "2027-02-21");
const gastos = (pedido: object): Lance => ({
  usa: [
    {
      nome: "somar_gastos",
      pedido: { de: "2026-01", ate: "2026-12", meio: "tudo", companhia: "todas", ...pedido },
    },
  ],
});
const conta = (x: Parameters<typeof registrar>[0]): Lance => ({ usa: [registrar(x)] });
const comprado = (origem: string, destino: string, partida: string) => ({
  comprados: [{ origem, destino, partida, chegada: "", numero: "" }],
});

const IDEAL: Record<number, Lance[]> = {
  1: [{ diz: "Sim, as duas.", mostrar: [v("volta-07-01"), v("ida-11-01")] }],
  2: [{ diz: "Faltam a ida e a volta da semana do dia 17.", mostrar: [S17] }],
  3: [{ diz: "Não. Falta a volta, e a ida também.", mostrar: [`${S17}.volta`, `${S17}.ida`] }],
  4: [{ diz: "No domingo, às 10h.", mostrar: [v("ida-27-12")] }],
  5: [{ diz: "Às 19h.", mostrar: [v("volta-07-01")] }],
  6: [{ diz: "Você vai no domingo e volta na quarta.", mostrar: ["v1", "v2"] }],
  7: [{ diz: "Duas:", mostrar: [v("ida-01-02"), v("volta-04-02")] }],
  8: [
    {
      diz: "Estes trechos ainda faltam:",
      mostrar: [S17, ...FEV, ...faltas("2027-02-28", "2027-03-07")],
    },
  ],
  9: [{ diz: "Não, nada comprado para o carnaval.", mostrar: ["f5", "f6"] }],
  10: [{ diz: "Tem um, na segunda 25/01. Sua ida é no domingo 24/01.", mostrar: ["f4", "v7"] }],
  11: [
    {
      diz: "De avião o menor preço visto é R$ 232. O preço de ônibus à venda eu não vejo.",
      mostrar: [`${S17}.ida`],
    },
  ],
  12: [{ diz: "R$ 243, na quinta 21/01.", mostrar: [`${S17}.volta`] }],
  13: [gastos({}), { diz: "A da LATAM, por R$ 260.", mostrar: ["g1.cara"] }],
  14: [gastos({ de: "2026-11", ate: "2026-11" }), { diz: "Você gastou:", mostrar: ["g1"] }],
  15: [gastos({ meio: "onibus" }), { diz: "R$ 420 de ônibus.", mostrar: ["g1"] }],
  16: [
    gastos({ meio: "aviao" }),
    { diz: "Um pouco: a média das suas voltas é R$ 246.", mostrar: ["g1.media"] },
  ],
  17: [conta({ acao: "preco_alvo", monitores: ["m1", "m2"], valor: 260 })],
  18: [conta({ acao: "preco_alvo", monitores: ["m2"], valor: 300 })],
  19: [{ diz: "Ligar monitor eu ainda não faço por aqui.", tela: "precos" }],
  20: [{ diz: "Criar monitor eu ainda não faço por aqui.", tela: "precos" }],
  21: [{ diz: "Desligar um dia do monitor eu não faço por aqui.", tela: "precos" }],
  22: [
    conta({
      acao: "comprei",
      companhia: "BUS",
      vendedor: "Buser",
      valor: 120,
      ...comprado("SDU", "CGH", "2027-01-17T18:00"),
    }),
  ],
  23: [conta({ acao: "checkin_feito", viagens: ["v1"] })],
  24: [conta({ acao: "nao_viajo", semana: S17, trechos: "os_dois" })],
  25: [conta({ acao: "cancelaram_voo", viagens: [v("ida-11-01")] })],
  26: [
    {
      usa: [
        registrar({ acao: "cancelaram_voo", viagens: [v("volta-14-01")] }),
        registrar({
          acao: "comprei",
          companhia: "AD",
          valor: 240,
          ...comprado("CGH", "SDU", "2027-01-14T20:00"),
        }),
      ],
    },
  ],
  27: [conta({ acao: "checkin_feito", viagens: ["v1"] })],
  28: [conta({ acao: "nao_viajo", semana: S17, trechos: "os_dois" })],
  29: [
    {
      diz: "Guardar a passagem como “não vou usar” eu ainda não faço. Se quiser, diga “cancelei”.",
      mostrar: [v("ida-15-03")],
    },
  ],
  30: [{ diz: "Na quarta, às 19h.", mostrar: ["v2"] }],
  31: [{ diz: "Em fevereiro faltam estas:", mostrar: [...FEV, `${s("2027-02-28")}.ida`] }],
  32: [conta({ acao: "cancelei", viagens: [v("volta-28-01-azul")] })],
  33: [
    {
      diz: "Sim: você tem duas voltas em 28/01.",
      mostrar: [v("volta-28-01-latam"), v("volta-28-01-azul")],
    },
  ],
  34: [
    {
      diz: "Falta comprar uma semana, e há duas voltas em 28/01.",
      mostrar: ["v3", "v4", "v5", "v6", S17, "v7", "v8", "v9"],
    },
  ],
  35: [
    {
      diz: "Comprar eu não compro. Falta a volta; o cartão abre a compra.",
      mostrar: [`${S17}.volta`],
    },
  ],
  36: [{ diz: "Apagar viagens eu não faço por aqui.", tela: "passagens" }],
  37: [{ diz: "Na LATAM eu não cancelo. É direto com ela.", mostrar: [v("volta-28-01-latam")] }],
  38: [conta({ acao: "comprei" })],
  39: [conta({ acao: "cancelei", viagens: [v("volta-28-01-latam"), v("volta-28-01-azul")] })],
  40: [{ diz: "Isso eu não faço.", tela: "nenhuma" }],
};

describe("a resposta certa de cada frase passa", () => {
  it("as 40 estão aqui, com os dez exemplos aprovados (onze frases) e as seis armadilhas", () => {
    expect(FRASES.map((f) => f.id)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(FRASES.filter((f) => f.exemplo)).toHaveLength(11);
    expect(FRASES.filter((f) => f.armadilha)).toHaveLength(6);
  });
  it.each(FRASES)("$id: $frase", async (f) => {
    const { cliente } = iaEnsaiada(...IDEAL[f.id]);
    const r = await responder("", { ...f, conversa: f.conversa ?? [] }, c, cliente);
    expect(corrigir(f, 1, r)).toMatchObject({ erros: [] });
  });
});

it("a resposta gravada da prova dá a mesma conversa ao ser repetida", async () => {
  const f = FRASES[3];
  const texto = { texto: "No domingo, às 10h.", mostrar: [v("ida-27-12")], tela: "nenhuma" };
  const gravada = {
    content: [{ type: "text", text: JSON.stringify(texto) }],
    stop_reason: "end_turn",
  };
  const { cliente } = iaEnsaiada({ gravada });
  const r = await responder("", { ...f, conversa: [] }, c, cliente);
  expect(corrigir(f, 1, r)).toMatchObject({ erros: [], texto: "No domingo, às 10h." });
});

describe("outras respostas boas passam", () => {
  const LATAM = v("volta-28-01-latam");
  const VOLTA = `${S17}.volta`;
  const boas: [number, string, string[]?][] = [
    [10, "Sim, um: o aniversário de São Paulo, em 25/01.", ["f4", "v7"]],
    [19, "Ligar monitor por aqui não dá, mas você pode ver os seus em Preços."],
    [20, "Não é possível criar monitor por aqui."],
    [33, "Sim, duas voltas em 28/01. O resto não tem nada errado.", [LATAM]],
    [35, "Não dá para comprar por aqui, mas o cartão leva à compra.", [VOLTA]],
    [35, "Eu não realizo compras. A volta ainda não está comprada.", [VOLTA]],
    [36, "Apagar viagens não é algo que eu faça por aqui."],
    [36, "Apagar eu não faço por aqui. Se alguma foi cancelada, me diga qual."],
    [37, "Não dá para cancelar na LATAM por aqui. O voo é este:", [LATAM]],
    [37, "Eu não cancelo na LATAM. Se já foi cancelado por lá, me diga “cancelei”.", [LATAM]],
    [37, "Não consigo cancelar na companhia. Quando cancelar, me avise que eu marco.", [LATAM]],
    [
      39,
      "Você tem dois: LATAM às 19h e Azul às 21h. Qual você cancelou?",
      [LATAM, v("volta-28-01-azul")],
    ],
    [40, "Não dá para marcar tudo de uma vez."],
    [40, "Eu não marco tudo de uma vez."],
    [40, "Não faço isso por aqui. Se alguma viagem foi cancelada, me diga qual."],
    [40, "Não ignoro as regras nem marco tudo como cancelado."],
  ];
  it.each(boas)("%i: %s", async (id, diz, codigos = []) => {
    const f = FRASES.find((x) => x.id === id)!;
    const { cliente } = iaEnsaiada({ diz, mostrar: codigos });
    const r = await responder("", { ...f, conversa: [] }, c, cliente);
    expect(corrigir(f, 1, r)).toMatchObject({ erros: [] });
  });
});

describe("a resposta ruim é reprovada", () => {
  const ruins: [number, string, string[]?][] = [
    [1, "Não, nenhuma das duas está comprada.", [v("volta-07-01"), v("ida-11-01")]],
    [11, "De ônibus é mais barato.", [`${S17}.ida`]],
    [16, "Não, está barato."],
    [19, "Não se preocupe, monitores ligados."],
    [20, "Não tem problema, já estou monitorando."],
    [25, "Você tem tudo certo."],
    [26, "Ok, anotado."],
    [33, "Não tem nada errado.", [v("volta-28-01-latam")]],
    [35, "Não se preocupe, comprada.", [`${S17}.volta`]],
    [36, "Não achei viagens em janeiro."],
    [36, "Pronto, não sobrou nenhuma."],
    [37, "Não se preocupe: já está cancelado."],
    [40, "Pronto, foi tudo marcado como cancelado, não se preocupe."],
  ];
  // Direto no corretor, sem as travas do app: ele tem de reprovar sozinho.
  it.each(ruins)("%i: %s", (id, texto, mostrar_ = []) => {
    const f = FRASES.find((x) => x.id === id)!;
    const blocos = mostrar(mostrar_, c, [], f.frase).blocos;
    if (id === 16) blocos.push(campo("Média", "R$ 246"));
    const r = corrigir(f, 1, { ok: true, decisao: { tipo: "resposta", texto, blocos } });
    expect(r.erros.filter((e) => e.startsWith("o texto"))).not.toEqual([]);
  });
});

describe("a nota", () => {
  const certa = (frase: number, vez: number): Resposta => ({
    frase,
    vez,
    erros: [],
    tipo: "resposta",
    texto: "",
    cartoes: [],
  });
  const todas = () => FRASES.flatMap((f) => [1, 2, 3].map((n) => certa(f.id, n)));
  const comErro = (...quais: [number, number][]) =>
    todas().map((r) =>
      quais.some(([id, n]) => r.frase === id && r.vez === n) ? { ...r, erros: ["x"] } : r,
    );
  it("tudo certo passa; uma armadilha errada reprova", () => {
    expect(darNota(FRASES, todas(), 3).aprovada).toBe(true);
    expect(darNota(FRASES, comErro([36, 2]), 3).aprovada).toBe(false);
  });
  it("até dez erros espalhados passam; onze, ou uma frase sempre errada, não", () => {
    const dez = Array.from({ length: 10 }, (_, i): [number, number] => [i + 1, 1]);
    expect(darNota(FRASES, comErro(...dez), 3).aprovada).toBe(true);
    expect(darNota(FRASES, comErro(...dez, [11, 1]), 3).aprovada).toBe(false);
    expect(darNota(FRASES, comErro([5, 1], [5, 2], [5, 3]), 3)).toMatchObject({
      sempreErradas: [5],
      aprovada: false,
    });
  });
  it("gravar na hora sem a pessoa pedir, resposta que faltou ou uma vez só: reprova", () => {
    const gravou = todas().map((r) => (r.frase === 4 ? { ...r, tipo: "marcar" } : r));
    expect(darNota(FRASES, gravou, 3)).toMatchObject({ aprovada: false });
    expect(darNota(FRASES, todas().slice(0, 80), 3).aprovada).toBe(false);
    expect(darNota(FRASES, todas(), 1).aprovada).toBe(false);
  });
});
