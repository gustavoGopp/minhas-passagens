import { describe, expect, it } from "vitest";
import {
  DATAS_COM_VIAGEM_PROXIMA,
  candidatas,
  datasComVoo,
  escolherDatas,
  faixaDasDatas,
  grupoDaBusca,
  intervaloDoCalendario,
  lerMarca,
  marcaDaBusca,
  rodizio,
  vagasDaRota,
  type BuscaAnterior,
  type Candidata,
} from "./calendario";

// Regra aprovada pelo dono em 04/12 (busca do Google de 2 a 5 meses à frente). Cada
// teste "linha N" é uma linha da tabela aprovada. As linhas 1, 7, 8, 9 (segunda
// tentativa) e 10 dependem de banco e rede: estão em tests/integracao/piloto-calendario.

const HOJE = "2027-03-01";
const precos = (lista: [string, number][]) => new Map(lista);
const c = (date: string, calCents: number | null, monitorId = "m1"): Candidata => ({
  monitorId,
  date,
  calCents,
});
const anterior = (
  date: string,
  roundDate: string,
  calCents: number | null,
  monitorId = "m1",
): BuscaAnterior => ({ monitorId, date, roundDate, calCents });

describe("faixa do calendário", () => {
  it("linha 1: a busca de calendário vai de hoje+60 a hoje+150", () => {
    expect(intervaloDoCalendario(HOJE)).toEqual({ inicio: "2027-04-30", fim: "2027-07-29" });
  });

  it("as datas candidatas vão de hoje+61 a hoje+150 (o dia hoje+60 fica só no calendário)", () => {
    expect(faixaDasDatas(HOJE)).toEqual({ inicio: "2027-05-01", fim: "2027-07-29" });
  });
});

describe("datas candidatas", () => {
  const faixa = faixaDasDatas(HOJE);

  it("linha 2: candidatas são as datas-alvo dentro da faixa que vieram com preço no calendário", () => {
    const r = candidatas({
      monitorId: "m1",
      // Antes da faixa, sem preço, duas boas e depois da faixa.
      alvos: ["2027-04-26", "2027-05-03", "2027-05-10", "2027-05-17", "2027-08-02"],
      faixa,
      precos: precos([
        ["2027-04-26", 20000],
        ["2027-05-10", 31000],
        ["2027-05-17", 29000],
        ["2027-08-02", 15000],
        // Tem preço, mas não é data-alvo do monitor.
        ["2027-05-11", 10000],
      ]),
      comVoo: new Set(),
    });
    expect(r).toEqual([c("2027-05-10", 31000), c("2027-05-17", 29000)]);
  });

  it("linha 3: data em que a pessoa já tem voo ativo no mesmo trecho não é candidata", () => {
    const r = candidatas({
      monitorId: "m1",
      alvos: ["2027-05-10", "2027-05-17"],
      faixa,
      precos: precos([
        ["2027-05-10", 31000],
        ["2027-05-17", 29000],
      ]),
      comVoo: new Set(["2027-05-17"]),
    });
    expect(r).toEqual([c("2027-05-10", 31000)]);
  });

  it("linha 3: voo ativo conta pelo dia local da partida, no mesmo trecho; cancelado, ônibus e outro trecho não contam", () => {
    const voo = {
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-05-17T10:00:00Z",
      status: "active",
    };
    const datas = datasComVoo(
      [
        voo,
        // 01:30 UTC de 25/05 ainda é 24/05 à noite no Rio.
        { ...voo, departs_at: "2027-05-25T01:30:00Z" },
        { ...voo, departs_at: "2027-06-07T10:00:00Z", status: "cancelled" },
        { ...voo, departs_at: "2027-06-14T10:00:00Z", airline: "BUS" },
        { ...voo, departs_at: "2027-06-21T10:00:00Z", origin: "GIG" },
        { ...voo, departs_at: "2027-06-28T10:00:00Z", origin: "CGH", destination: "SDU" },
      ],
      { origin: "SDU", destination: "CGH" },
    );
    expect([...datas].sort()).toEqual(["2027-05-17", "2027-05-24"]);
  });
});

describe("escolha das datas que ganham busca por data", () => {
  const cinco = [
    c("2027-05-03", 40000),
    c("2027-05-10", 31000),
    c("2027-05-17", 29000),
    c("2027-05-24", 35000),
    c("2027-05-31", 33000),
  ];

  it("linha 4: as até 4 mais baratas do calendário, da mais barata para a mais cara", () => {
    expect(escolherDatas(cinco, [], HOJE, 4).map((x) => x.date)).toEqual([
      "2027-05-17",
      "2027-05-10",
      "2027-05-31",
      "2027-05-24",
    ]);
    expect(escolherDatas(cinco.slice(0, 2), [], HOJE, 4)).toHaveLength(2);
    expect(escolherDatas(cinco, [], HOJE, 0)).toEqual([]);
  });

  it("linha 4: no empate de preço, ganha a data mais próxima", () => {
    const empate = [c("2027-06-07", 30000), c("2027-05-10", 30000), c("2027-05-24", 30000)];
    expect(escolherDatas(empate, [], HOJE, 2).map((x) => x.date)).toEqual([
      "2027-05-10",
      "2027-05-24",
    ]);
  });

  it("no empate, primeiro a data nunca buscada, depois a buscada há mais tempo (dono, 28/12/2026)", () => {
    const empate = [
      c("2027-05-10", 27300),
      c("2027-05-17", 27300),
      c("2027-05-24", 27300),
      c("2027-05-31", 27200),
    ];
    const antes = [
      anterior("2027-05-10", "2027-02-20", 27300),
      anterior("2027-05-17", "2027-02-10", 27300),
      anterior("2027-05-31", "2027-02-20", 27200),
    ];
    expect(escolherDatas(empate, antes, HOJE, 4).map((x) => x.date)).toEqual([
      "2027-05-31",
      "2027-05-24",
      "2027-05-17",
      "2027-05-10",
    ]);
  });

  it("linha 4: o teto de 4 por pessoa por dia é dividido entre as rotas que ainda não buscaram hoje", () => {
    // Duas rotas, nada feito: 2 para cada.
    expect(vagasDaRota(0, 2)).toBe(2);
    // A primeira rota só usou 1: a segunda fica com as 3 que sobraram.
    expect(vagasDaRota(1, 1)).toBe(3);
    // Uma rota só: as 4.
    expect(vagasDaRota(0, 1)).toBe(4);
    // Três rotas: 2, depois 1, depois 1.
    expect(vagasDaRota(0, 3)).toBe(2);
    expect(vagasDaRota(2, 2)).toBe(1);
    expect(vagasDaRota(3, 1)).toBe(1);
    // Teto alcançado: nenhuma.
    expect(vagasDaRota(4, 1)).toBe(0);
    expect(vagasDaRota(7, 2)).toBe(0);
  });

  it("no dia em que há viagem próxima a olhar, são 3 (regra de 25/12), e a vaga a mais troca de rota a cada dia", () => {
    const perto = (escolhidas: number, rotas: number, dia: string) =>
      vagasDaRota(escolhidas, rotas, { teto: DATAS_COM_VIAGEM_PROXIMA, dia });
    // Um dia a primeira rota fica com 2; no outro, com 1. A segunda leva o resto.
    expect([perto(0, 2, "2027-03-01"), perto(0, 2, "2027-03-02")].sort()).toEqual([1, 2]);
    expect([perto(1, 1, "2027-03-01"), perto(2, 1, "2027-03-02")]).toEqual([2, 1]);
    expect(perto(0, 1, "2027-03-01")).toBe(3);
    // Mais rotas que vagas: nenhuma fica com zero enquanto houver vaga.
    expect(perto(0, 4, "2027-03-01")).toBe(1);
    expect(perto(0, 4, "2027-03-02")).toBe(1);
    expect(perto(3, 1, "2027-03-02")).toBe(0);
  });

  it("linha 5: data buscada nos últimos 3 dias só volta se o calendário caiu 10% ou mais; a vaga vai para a próxima", () => {
    const antes = [
      // Buscada ontem a R$ 290: hoje também R$ 290, não volta.
      anterior("2027-05-17", "2027-02-28", 29000),
      // Buscada há 3 dias a R$ 345: hoje R$ 310 (queda de 10,1%), volta.
      anterior("2027-05-10", "2027-02-26", 34500),
      // Buscada há 2 dias a R$ 360: hoje R$ 330 (queda de 8,3%), não volta.
      anterior("2027-05-31", "2027-02-27", 36000),
    ];
    expect(escolherDatas(cinco, antes, HOJE, 4).map((x) => x.date)).toEqual([
      "2027-05-10",
      "2027-05-24",
      "2027-05-03",
    ]);
  });

  it("linha 5: queda de exatamente 10% volta; busca de 4 dias atrás não segura a data", () => {
    const antes = [
      anterior("2027-05-17", "2027-02-28", 32223),
      anterior("2027-05-10", "2027-02-25", 31000),
    ];
    expect(
      escolherDatas([c("2027-05-17", 29000), c("2027-05-10", 31000)], antes, HOJE, 4).map(
        (x) => x.date,
      ),
    ).toEqual(["2027-05-17", "2027-05-10"]);
    // Um centavo a menos de queda: não volta.
    expect(
      escolherDatas(
        [c("2027-05-17", 29000)],
        [anterior("2027-05-17", "2027-02-28", 32222)],
        HOJE,
        4,
      ),
    ).toEqual([]);
  });

  it("linha 5: vale a busca mais recente da data; sem o preço do calendário daquela busca, na dúvida não volta", () => {
    const antes = [
      // A mais recente (ontem) foi a R$ 300; a de 3 dias atrás, a R$ 400, não conta.
      anterior("2027-05-17", "2027-02-26", 40000),
      anterior("2027-05-17", "2027-02-28", 30000),
      // Buscada no rodízio, sem preço de calendário.
      anterior("2027-05-10", "2027-02-28", null),
      // Busca de outro monitor na mesma data não segura a deste.
      anterior("2027-05-24", "2027-02-28", 35000, "m2"),
    ];
    expect(escolherDatas(cinco, antes, HOJE, 4).map((x) => x.date)).toEqual([
      "2027-05-31",
      "2027-05-24",
      "2027-05-03",
    ]);
  });
});

describe("rodízio da rota sem calendário", () => {
  const alvos = ["2027-05-06", "2027-05-07", "2027-05-13", "2027-05-14", "2027-05-20"].map(
    (date) => ({ monitorId: "m1", date }),
  );

  it("linha 9: até 4 datas-alvo por dia, primeiro as nunca buscadas, depois as buscadas há mais tempo", () => {
    expect(rodizio(alvos, [], HOJE, 4).map((x) => x.date)).toEqual([
      "2027-05-06",
      "2027-05-07",
      "2027-05-13",
      "2027-05-14",
    ]);
    const antes = [
      anterior("2027-05-06", "2027-02-27", null),
      anterior("2027-05-07", "2027-02-25", null),
      anterior("2027-05-13", "2027-02-28", null),
      // Vale a busca mais recente da data.
      anterior("2027-05-13", "2027-02-20", null),
    ];
    expect(rodizio(alvos, antes, HOJE, 4)).toEqual([
      c("2027-05-14", null),
      c("2027-05-20", null),
      c("2027-05-07", null),
      c("2027-05-06", null),
    ]);
    expect(rodizio(alvos, antes, HOJE, 2).map((x) => x.date)).toEqual(["2027-05-14", "2027-05-20"]);
  });

  it("linha 9: data já buscada hoje não entra de novo no rodízio", () => {
    expect(
      rodizio(alvos.slice(0, 2), [anterior("2027-05-06", HOJE, null)], HOJE, 4).map((x) => x.date),
    ).toEqual(["2027-05-07"]);
  });
});

// Tabela 2, aprovada pelo dono em 23/12/2026 (issue 129).
describe("dois monitores querem a mesma data na mesma rota", () => {
  const direto = grupoDaBusca({ allow_connections: false });
  const conexao = grupoDaBusca({ allow_connections: true });
  const de = (monitorId: string, grupo: string, date = "2027-05-10") => ({
    ...c(date, 30000, monitorId),
    grupo,
  });

  it("linha 1: uma busca só, e a vaga que sobra vai para a próxima data", () => {
    const lista = [
      de("semanal", direto),
      de("feriadao", direto),
      de("feriadao", direto, "2027-05-17"),
    ];
    expect(escolherDatas(lista, [], HOJE, 2).map((x) => [x.monitorId, x.date])).toEqual([
      ["semanal", "2027-05-10"],
      ["feriadao", "2027-05-17"],
    ]);
    expect(rodizio(lista, [], HOJE, 4)).toHaveLength(2);
  });

  it("linha 1: a busca feita ontem por um dos dois segura a data para o outro", () => {
    const ontem = [{ ...anterior("2027-05-10", "2027-02-28", 30000, "semanal"), grupo: direto }];
    expect(escolherDatas([de("feriadao", direto)], ontem, HOJE, 4)).toEqual([]);
  });

  it("linha 4: um aceita conexão e o outro só voo direto: duas buscas", () => {
    expect(
      escolherDatas([de("semanal", direto), de("feriadao", conexao)], [], HOJE, 4),
    ).toHaveLength(2);
  });
});

describe("marca da busca por data na tabela do piloto", () => {
  it("guarda o preço do calendário na hora da busca e lê de volta", () => {
    expect(marcaDaBusca(31000)).toBe("busca por data; calendario_centavos=31000");
    expect(lerMarca("busca por data; calendario_centavos=31000")).toEqual({
      porData: true,
      calCents: 31000,
    });
    expect(marcaDaBusca(null)).toBe("busca por data; rodizio");
    expect(lerMarca("busca por data; rodizio")).toEqual({ porData: true, calCents: null });
  });

  it("linha de calendário (nomes dos campos da resposta) não é busca por data; valor estranho não vira preço", () => {
    expect(lerMarca("prices, search_metadata, search_parameters")).toEqual({
      porData: false,
      calCents: null,
    });
    expect(lerMarca(null)).toEqual({ porData: false, calCents: null });
    expect(lerMarca("busca por data; calendario_centavos=-5")).toEqual({
      porData: true,
      calCents: null,
    });
    expect(lerMarca("busca por data; calendario_centavos=12abc")).toEqual({
      porData: true,
      calCents: null,
    });
  });
});
