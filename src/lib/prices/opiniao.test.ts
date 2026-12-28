/**
 * Os 16 exemplos aprovados pelo dono em 26/12/2026 ("Pode construir"). Os números de
 * SP → Rio e Rio → SP são os que o app viu no Google entre 5 e 26/12, sem feriado.
 */
import { describe, expect, test } from "vitest";
import { addDays } from "@/lib/holidays/dates";
import {
  economiaDaCompra as economia,
  opinar as opinarCru,
  perguntaDoTeto as perguntaCrua,
  resumirHistorico,
  type PrecoGuardado,
} from "./opiniao";

/** O real sai com espaço que não quebra a linha; os exemplos, com espaço comum. */
const comum = <T>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0/g, " "));
const opinar = (...a: Parameters<typeof opinarCru>) => comum(opinarCru(...a));
const perguntaDoTeto = (...a: Parameters<typeof perguntaCrua>) => comum(perguntaCrua(...a));
const economiaDaCompra = (...a: Parameters<typeof economia>) => comum(economia(...a));

const HOJE = "2026-12-26";
const TETO = 26000;

const SP_RIO = [
  226,
  226,
  256,
  259,
  263,
  263,
  263,
  265,
  265,
  265,
  268,
  268,
  270,
  282,
  282,
  282,
  335,
  ...Array(8).fill(383),
  413,
  413,
];
const RIO_SP = [
  268,
  273,
  287,
  353,
  376,
  376,
  ...Array(5).fill(381),
  401,
  410,
  411,
  437,
  438,
  439,
  453,
  484,
  499,
  610,
  771,
  793,
];

/** Um preço por dia de busca, em `datas` datas de voo, vistos nos últimos dias. */
const serie = (reais: number[], datas: number, antes = 90, deDias = 21): PrecoGuardado[] =>
  reais.map((r, i) => {
    const vistoEm = addDays(HOJE, -(i % deDias));
    return { data: addDays(HOJE, antes + (i % datas)), vistoEm, cents: r * 100 };
  });

const spRio = resumirHistorico(serie(SP_RIO, 13), HOJE);
const rioSp = resumirHistorico(serie(RIO_SP, 11), HOJE);
/** Exemplos 10 e 11: 14 datas, quatro delas a R$ 200 ou menos. */
const imaginado = (antes: number) =>
  resumirHistorico(
    serie([190, 195, 198, 200, 230, 240, 245, 250, 255, 260, 270, 280, 290, 300], 14, antes),
    HOJE,
  );

const de = (reais: number, dias: number, historico = spRio, resto = {}) =>
  opinar({
    cents: reais * 100,
    data: addDays(HOJE, dias),
    hoje: HOJE,
    tetoCents: TETO,
    pertoDeFeriado: false,
    confirmado: true,
    historico,
    ...resto,
  });

test("dá para esperar: só quando cabe no teto e já houve melhor (conselho de 27/12/2026)", () => {
  const vistos = Array.from({ length: 12 }, (_, i) => ({
    data: addDays("2027-04-01", i),
    vistoEm: "2026-12-26",
    cents: 20000 + i * 1000,
  }));
  const historico = resumirHistorico(vistos, "2026-12-27");
  const em = (cents: number, tetoCents: number) =>
    opinar({
      cents,
      tetoCents,
      data: "2027-04-01",
      hoje: "2026-12-27",
      pertoDeFeriado: false,
      confirmado: true,
      historico,
    }).daParaEsperar;
  expect(em(25000, 26000)).toBe(true);
  expect(em(20000, 26000)).toBeUndefined();
  expect(em(27000, 26000)).toBeUndefined();
});

describe("o preço no histórico do trecho (exemplos 1 a 11)", () => {
  test("a base dos exemplos é a que o dono viu", () => {
    expect(spRio.longe).toMatchObject({
      precos: 27,
      datas: 13,
      menorCents: 22600,
      baratoAteCents: 26300,
      meioCents: 28200,
    });
    expect(rioSp.longe).toMatchObject({
      precos: 23,
      datas: 11,
      menorCents: 26800,
      baratoAteCents: 37600,
      meioCents: 40100,
    });
  });

  test.each([
    [1, 226, 114, spRio, "Barato. Igual ao menor que já vi. Compre."],
    [2, 259, 82, spRio, "Barato e dentro do teto. Compre."],
    [3, 282, 69, spRio, "Normal. R$ 22 acima do teto."],
    [4, 383, 90, spRio, "Caro: R$ 101 acima do preço do meio. Dá para esperar."],
    [5, 353, 70, rioSp, "Barato para este trecho, mas R$ 93 acima do seu teto."],
    [6, 610, 72, rioSp, "Caro: R$ 209 acima do preço do meio. Dá para esperar."],
    [
      10,
      245,
      70,
      imaginado(90),
      "Cabe no teto, mas 4 das 14 datas que vi custaram R$ 200 ou menos. Dá para esperar.",
    ],
  ])("exemplo %i: R$ %i faltando %i dias", (_n, reais, dias, historico, frase) => {
    expect(de(reais, dias, historico).frase).toBe(frase);
  });

  test("exemplo 7: poucas datas vistas", () => {
    const poucas = resumirHistorico(serie([300, 310, 320], 3, 30), HOJE);
    expect(de(300, 20, poucas)).toMatchObject({
      nivel: null,
      frase: "Ainda não sei se é bom: vi poucos preços. O teto continua valendo.",
    });
  });

  test("exemplo 8: perto de feriado", () => {
    expect(de(226, 90, spRio, { pertoDeFeriado: true })).toMatchObject({
      nivel: null,
      frase: "Perto de feriado. Não comparo com dias comuns.",
    });
  });

  test("exemplo 9: preço que só a fonte grátis viu", () => {
    expect(de(226, 90, spRio, { confirmado: false })).toMatchObject({
      nivel: null,
      frase: "Preço não confirmado no Google. Sem opinião.",
    });
  });

  test("exemplo 11: falta pouco", () => {
    expect(de(245, 12, imaginado(14)).frase).toBe("Cabe no teto e falta pouco. Compre.");
  });
});

describe("as bordas das regras", () => {
  test("mais barato do que tudo que já viu", () => {
    expect(de(199, 90).frase).toBe("Barato. O menor que já vi. Compre.");
  });

  test("sem voo aberto hoje, nenhuma frase diz para comprar (dono, 28/12/2026)", () => {
    const semVoo = (cents: number, dias: number, h = spRio) =>
      de(cents, dias, h, { podeComprar: false }).frase;
    expect(semVoo(199, 90)).toBe("Barato. O menor que já vi.");
    expect(semVoo(226, 114)).toBe("Barato. Igual ao menor que já vi.");
    expect(semVoo(259, 82)).toBe("Barato e dentro do teto.");
    expect(semVoo(245, 12, imaginado(14))).toBe("Cabe no teto e falta pouco.");
  });

  test("caro é a partir de 20% acima do meio", () => {
    expect(de(338, 90).nivel).toBe("normal"); // 282 x 1,2 = 338,40
    expect(de(339, 90).nivel).toBe("caro");
  });

  test("só sugere esperar com mais de 30 dias pela frente", () => {
    const perto = resumirHistorico(serie(SP_RIO, 13, 20), HOJE);
    expect(de(383, 31, perto).frase).toMatch(/Dá para esperar\.$/);
    expect(de(383, 30, perto).frase).toBe("Caro: R$ 101 acima do preço do meio.");
  });

  test("voo perto não se compara com preço visto de longe", () => {
    expect(de(226, 60).nivel).toBeNull();
    expect(de(226, 61).nivel).toBe("barato");
  });

  test("8 datas já bastam; 7, não", () => {
    expect(de(300, 90, resumirHistorico(serie(Array(20).fill(300), 7), HOJE)).nivel).toBeNull();
    expect(de(300, 90, resumirHistorico(serie(Array(20).fill(300), 8), HOJE)).nivel).toBe("barato");
  });

  test("preço visto há mais de 90 dias, ou depois de hoje, não conta", () => {
    const velhos = serie(SP_RIO, 13).map((p) => ({ ...p, vistoEm: addDays(HOJE, -91) }));
    expect(resumirHistorico(velhos, HOJE).longe).toBeNull();
    const futuros = serie(SP_RIO, 13).map((p) => ({ ...p, vistoEm: addDays(HOJE, 1) }));
    expect(resumirHistorico(futuros, HOJE).longe).toBeNull();
  });

  test("a mesma data vista duas vezes no dia conta uma vez, pelo menor preço", () => {
    const vistas = serie([300, 310, 320, 330, 340, 350, 360, 370], 8, 90, 1);
    const maisCaras = vistas.map((p) => ({ ...p, cents: p.cents + 5000 }));
    const r = resumirHistorico([...maisCaras, ...vistas], HOJE);
    expect(r.longe).toMatchObject({ precos: 8, menorCents: 30000 });
  });
});

describe("a pergunta do teto (exemplos 12 e 13)", () => {
  /** Um mês de histórico: a primeira busca foi há 30 dias. */
  const comUmMes = (p: PrecoGuardado[]) =>
    p.map((x, i) => (i === 0 ? { ...x, vistoEm: addDays(HOJE, -30) } : x));
  const perguntar = (precos: PrecoGuardado[], respostas = {}, tetoCents = TETO) =>
    perguntaDoTeto({ precos, hoje: HOJE, tetoCents, respostas: [], ...respostas });
  const resposta = (pergunta: "baixar" | "subir", aceitou: boolean, dias: number) => ({
    respostas: [{ pergunta, aceitou, dia: addDays(HOJE, -dias) }],
  });
  const baratos = comUmMes(
    serie([190, 195, 198, 200, 230, 240, 245, 250, 255, 260, 270, 280, 290, 300], 14),
  );
  const caros = comUmMes(serie(RIO_SP, 11));

  test("exemplo 12: o barato fica um mês bem abaixo do teto", () => {
    expect(perguntar(baratos)).toEqual({
      pergunta: "baixar",
      sugeridoCents: 20000,
      motivo: "Os preços baratos deste trecho vão até R$ 200.",
      frase: "Quer baixar o teto para R$ 200?",
    });
  });

  test("exemplo 13: um mês sem nenhum preço no teto", () => {
    expect(perguntar(caros)).toEqual({
      pergunta: "subir",
      sugeridoCents: 37600,
      motivo: "Seu teto não pegou nenhum dos 23 preços. Os baratos vão até R$ 376.",
      frase: "Quer outro teto só para este trecho?",
    });
  });

  test("menos de um mês de histórico: não pergunta nada", () => {
    expect(perguntar(serie(RIO_SP, 11))).toBeNull();
    expect(perguntar(caros.slice(0, 7))).toBeNull();
  });

  test("um preço no teto basta para não pedir teto maior", () => {
    expect(perguntar([...caros, { data: "2027-04-20", vistoEm: HOJE, cents: 26000 }])).toBeNull();
  });

  test("barato só um pouco abaixo do teto não vira pergunta", () => {
    expect(perguntar(baratos, {}, 21000)).toBeNull();
  });

  test("não para baixar: volta em um mês; não para subir: volta em 3 meses", () => {
    expect(perguntar(baratos, resposta("baixar", false, 29))).toBeNull();
    expect(perguntar(baratos, resposta("baixar", false, 30))?.pergunta).toBe("baixar");
    expect(perguntar(caros, resposta("subir", false, 89))).toBeNull();
    expect(perguntar(caros, resposta("subir", false, 90))?.pergunta).toBe("subir");
  });

  test("depois de mudar o teto, um mês sem perguntar nada", () => {
    expect(perguntar(baratos, resposta("subir", true, 29))).toBeNull();
    expect(perguntar(baratos, resposta("subir", true, 30))?.pergunta).toBe("baixar");
  });
});

describe("o dinheiro economizado (exemplos 14 a 16)", () => {
  const trecho = { data: addDays(HOJE, 90), pertoDeFeriado: false, historico: spRio };
  test("14 e 15: pagou menos ou mais que o meio", () => {
    expect(economiaDaCompra(25900, HOJE, [trecho])).toEqual({
      cents: 2300,
      frase: "Economizou R$ 23.",
    });
    expect(economiaDaCompra(31000, HOJE, [trecho])).toEqual({
      cents: -2800,
      frase: "Pagou R$ 28 a mais.",
    });
  });

  test("16: sem histórico que baste, não conta", () => {
    const vazio = { ...trecho, historico: { perto: null, longe: null } };
    expect(economiaDaCompra(25900, HOJE, [vazio])).toBeNull();
    // Ida e volta: um trecho sem base tira a compra inteira da conta.
    expect(economiaDaCompra(50000, HOJE, [trecho, vazio])).toBeNull();
    expect(economiaDaCompra(25900, HOJE, [{ ...trecho, pertoDeFeriado: true }])).toBeNull();
    expect(economiaDaCompra(25900, HOJE, [])).toBeNull();
  });

  test("ida e volta juntas contra a soma dos dois meios", () => {
    expect(economiaDaCompra(56000, HOJE, [trecho, trecho])?.cents).toBe(400);
  });

  test("igual ao meio", () => {
    expect(economiaDaCompra(28200, HOJE, [trecho])).toEqual({
      cents: 0,
      frase: "Pagou o preço do meio.",
    });
  });
});
