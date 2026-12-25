import { describe, expect, it } from "vitest";
import {
  avisosDaLeitura,
  resultadoDaImportacao,
  resumoDaRevisao,
  vistaDoCandidato,
  linhasDaMudanca,
  textoDoJunto,
} from "./revisao";

const perna = (origin: string, destination: string, departure_local: string) => ({
  airline: "G3",
  flight_number: "G31020",
  origin,
  destination,
  departure_local,
  arrival_local: "",
  passenger: "",
});

describe("resumo da revisão, sem 'nova(s)'", () => {
  it("só as categorias que existem, no singular ou no plural", () => {
    expect(resumoDaRevisao({ new: 2, update: 1, cancel: 0, duplicate: 1 })).toBe(
      "4 passagens encontradas: 2 novas, 1 remarcação e 1 já cadastrada",
    );
    expect(resumoDaRevisao({ new: 1, update: 0, cancel: 0, duplicate: 0 })).toBe(
      "1 passagem encontrada: 1 nova",
    );
    expect(resumoDaRevisao({ new: 0, update: 0, cancel: 2, duplicate: 3 })).toBe(
      "5 passagens encontradas: 2 cancelamentos e 3 já cadastradas",
    );
  });
});

describe("resultado da importação", () => {
  it("diz o que entrou, sem zeros", () => {
    expect(resultadoDaImportacao({ imported: 2, updated: 1, cancelled: 0 })).toBe(
      "Importadas: 2 novas e 1 remarcação.",
    );
    expect(resultadoDaImportacao({ imported: 1, updated: 0, cancelled: 1 })).toBe(
      "Importadas: 1 nova e 1 cancelamento.",
    );
    expect(resultadoDaImportacao({ imported: 0, updated: 0, cancelled: 0 })).toBe(
      "Nada foi importado.",
    );
  });
});

describe("cada passagem encontrada no e-mail", () => {
  it("rota com →, dia da semana, data com ano e hora do aeroporto", () => {
    expect(
      vistaDoCandidato({
        airline: "G3",
        locator: "ABC123",
        amount: "450,00",
        miles: "",
        status: "active",
        legs: [perna("SDU", "CGH", "2026-12-09T07:00"), perna("CGH", "SDU", "2026-12-11T19:00")],
      }),
    ).toEqual({
      rota: "SDU → CGH · CGH → SDU",
      quando: "qua 09/12/2026 às 07:00",
      apoio: "Gol, localizador ABC123, R$ 450,00",
    });
  });

  it("milhas e cancelada", () => {
    expect(
      vistaDoCandidato({
        airline: "LA",
        locator: "",
        amount: "",
        miles: "12000",
        status: "cancelled",
        legs: [perna("GRU", "SSA", "2027-01-05T10:15")],
      }).apoio,
    ).toBe("LATAM, 12.000 milhas, cancelada");
  });
});

describe("e-mails que entraram junto com outra linha", () => {
  it("não contam como passagem nem como 'já cadastrada'", () => {
    expect(resumoDaRevisao({ new: 2, update: 0, cancel: 0, duplicate: 1, junto: 3 })).toBe(
      "3 passagens encontradas: 2 novas e 1 já cadastrada; mais 3 e-mails das mesmas passagens",
    );
    expect(resumoDaRevisao({ new: 1, update: 0, cancel: 0, duplicate: 0, junto: 1 })).toBe(
      "1 passagem encontrada: 1 nova; mais 1 e-mail da mesma passagem",
    );
  });
});

// Issue 115: o "antes e depois" de um e-mail que mexe em passagem já cadastrada.
describe("o que muda na passagem cadastrada", () => {
  it("uma frase por trecho: o que muda de horário, o que entra e o que sai", () => {
    expect(
      linhasDaMudanca({
        muda: [
          { id: "a", rota: "SDU → CGH", antes: "2026-12-14T07:00", depois: "2026-12-15T09:00" },
        ],
        entra: [{ rota: "CGH → BSB", depois: "2026-12-16T08:00" }],
        sai: [{ id: "b", rota: "CGH → SDU", antes: "2026-12-17T19:00" }],
      }),
    ).toEqual([
      "SDU → CGH: antes seg 14/12/2026 às 07:00; depois ter 15/12/2026 às 09:00.",
      "CGH → BSB: trecho novo, qua 16/12/2026 às 08:00.",
      "CGH → SDU de qui 17/12/2026 às 19:00: sai da passagem.",
    ]);
  });

  it("sem mudança, nenhuma frase", () => {
    expect(linhasDaMudanca({ muda: [], entra: [], sai: [] })).toEqual([]);
    expect(linhasDaMudanca(undefined)).toEqual([]);
  });
});

// Resposta do dono em 04/12: o e-mail que entrou em outra linha diz o código da passagem.
describe("texto do e-mail que entrou junto com outra linha", () => {
  it("com código: diz o código da passagem", () => {
    expect(
      textoDoJunto({ locator: "abc123", legs: [perna("SDU", "CGH", "2026-12-14T07:00")] }),
    ).toBe("Junto com a passagem ABC123");
  });

  it("sem código: diz a rota e o dia do primeiro trecho", () => {
    expect(textoDoJunto({ locator: " ", legs: [perna("SDU", "CGH", "2026-12-14T07:00")] })).toBe(
      "Junto com a passagem de SDU → CGH, seg 14/12/2026",
    );
  });

  it("sem a passagem: texto geral", () => {
    expect(textoDoJunto(undefined)).toBe("Junto com outra linha");
  });
});

describe("avisos da leitura, na linha de Importar", () => {
  it("só o que o app marcou para conferir, sem repetir; o resto das observações não", () => {
    const notas =
      "Pedido da agência: PED1.\nConferir: localizador não aparece no texto.\nConferir: localizador não aparece no texto.\nConferir: e-mail muito longo.";
    expect(avisosDaLeitura(notas)).toEqual([
      "Conferir: localizador não aparece no texto.",
      "Conferir: e-mail muito longo.",
    ]);
    expect(avisosDaLeitura("")).toEqual([]);
  });
});
