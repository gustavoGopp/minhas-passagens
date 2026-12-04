import { describe, expect, it } from "vitest";
import { aeroportosDaCidade, cidadeNoLugarDoCodigo, perguntaDaCidade } from "./cidade-no-campo";

// M3 da auditoria de telas: "Rio" em De não vira o aeroporto desconhecido "RIO". O campo
// aceita 3 letras; quando elas não são código de aeroporto e começam o nome de uma cidade
// da lista brasileira, a tela pergunta qual aeroporto.
describe("aeroportos da cidade digitada", () => {
  const codigos = (t: string) => aeroportosDaCidade(t).map((a) => a.iata);

  it("RIO: Rio de Janeiro (SDU e GIG) e Rio Branco", () => {
    expect(codigos("RIO")).toEqual(["SDU", "GIG", "RBR"]);
  });

  it("SAO, sem acento: as cidades que começam por São", () => {
    expect(codigos("SAO")).toEqual(expect.arrayContaining(["CGH", "SLZ"]));
  });

  it("cidade com um aeroporto só: um código", () => {
    expect(aeroportosDaCidade("SAL")).toEqual([
      expect.objectContaining({ iata: "SSA", cidade: "Salvador" }),
    ]);
  });

  it("código de aeroporto conhecido continua como hoje, mesmo sendo começo de cidade", () => {
    expect(codigos("BEL")).toEqual([]); // Belém, não Belo Horizonte
    expect(codigos("CUR")).toEqual([]);
    expect(codigos("SDU")).toEqual([]);
    expect(codigos("LIS")).toEqual([]); // estrangeiro da lista
  });

  it("3 letras que não são código nem cidade: caminho de hoje (aeroporto desconhecido)", () => {
    expect(codigos("ZZZ")).toEqual([]);
  });

  it("menos de 3 letras, ou com outros sinais: nada", () => {
    expect(codigos("")).toEqual([]);
    expect(codigos("RI")).toEqual([]);
    expect(codigos("R1O")).toEqual([]);
  });

  it("minúsculas e espaços contam como o campo grava", () => {
    expect(codigos(" rio ")).toEqual(["SDU", "GIG", "RBR"]);
  });
});

describe("pergunta embaixo do campo", () => {
  it("uma opção: diz qual", () => {
    expect(perguntaDaCidade("SAL", aeroportosDaCidade("SAL"))).toBe(
      "SAL não é código de aeroporto. Quis dizer Salvador (SSA)?",
    );
  });

  it("várias opções: pergunta qual", () => {
    expect(perguntaDaCidade("RIO", aeroportosDaCidade("RIO"))).toBe(
      "RIO não é código de aeroporto. Qual destes?",
    );
  });
});

describe("ao salvar: cidade no lugar do código", () => {
  const trecho = (origin: string, destination: string) => ({ origin, destination });

  it("De com RIO: aponta o campo, com a mensagem", () => {
    expect(cidadeNoLugarDoCodigo({ legs: [trecho("RIO", "CGH")] })).toEqual({
      chave: "legs.0.origin",
      nome: "Trecho 1, De",
      mensagem: "RIO não é código de aeroporto. Toque no aeroporto certo, embaixo do campo.",
    });
  });

  it("Para do trecho 2", () => {
    expect(
      cidadeNoLugarDoCodigo({ legs: [trecho("SDU", "CGH"), trecho("CGH", "SAL")] }),
    ).toMatchObject({ chave: "legs.1.destination", nome: "Trecho 2, Para" });
  });

  it("códigos certos, desconhecidos sem cidade ou dado sem forma: nada a apontar", () => {
    expect(cidadeNoLugarDoCodigo({ legs: [trecho("SDU", "CGH")] })).toBeNull();
    expect(cidadeNoLugarDoCodigo({ legs: [trecho("ZZZ", "CGH")] })).toBeNull();
    expect(cidadeNoLugarDoCodigo(null)).toBeNull();
    expect(cidadeNoLugarDoCodigo({ legs: "x" })).toBeNull();
    expect(cidadeNoLugarDoCodigo({ legs: [{ origin: 3 }] })).toBeNull();
  });
});
