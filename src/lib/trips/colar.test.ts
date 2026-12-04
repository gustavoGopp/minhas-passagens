import { describe, expect, it } from "vitest";
import { draftSchema, type FlightRow } from "./draft";
import { jaCadastrada, lerListaDeOnibus } from "./colar";

const HOJE = "2026-11-30";

describe("lista colada de passagens de ônibus", () => {
  it("lê uma linha completa", () => {
    const r = lerListaDeOnibus(
      "14/01/2027 22:50 | CGH > SDU | Barra Funda > Leblon | TESTE1 | Buser",
      HOJE,
    );
    expect(r.erros).toEqual([]);
    expect(r.rascunhos).toHaveLength(1);
    expect(r.rascunhos[0]).toMatchObject({
      airline: "BUS",
      locator: "TESTE1",
      seller: "Buser",
      source: "text",
      amount: "",
      purchased_on: "",
      legs: [
        {
          airline: "BUS",
          origin: "CGH",
          destination: "SDU",
          origin_place: "Barra Funda",
          destination_place: "Leblon",
          departure_local: "2027-01-14T22:50",
          arrival_local: "",
        },
      ],
    });
    expect(draftSchema.safeParse(r.rascunhos[0]).success).toBe(true);
  });

  it("código e empresa são opcionais; linha vazia e comentário são ignorados", () => {
    const r = lerListaDeOnibus(
      [
        "# ônibus de janeiro",
        "",
        "04/01/2027 22:50 | sdu > cgh | Leblon > Monumento às Bandeiras",
        "  07/01/2027 23:00|CGH>SDU|Shopping Eldorado>Flamengo|teste2  ",
      ].join("\n"),
      HOJE,
    );
    expect(r.erros).toEqual([]);
    expect(r.rascunhos.map((d) => [d.locator, d.seller, d.legs[0].origin])).toEqual([
      ["", "", "SDU"],
      ["TESTE2", "", "CGH"],
    ]);
  });

  // Valor ambíguo é recusado com mensagem, nunca gravado como outra coisa.
  it.each([
    ["14/01 22:50 | CGH > SDU | A > B", "data com dia, mês e ano"],
    ["31/02/2027 22:50 | CGH > SDU | A > B", "Esta data não existe"],
    ["14/01/2027 25:00 | CGH > SDU | A > B", "Hora inválida"],
    ["14/01/2027 | CGH > SDU | A > B", "data com dia, mês e ano"],
    ["14/01/2027 22:50 | São Paulo > Rio | A > B", "código de 3 letras"],
    ["14/01/2027 22:50 | CGH > CGH | A > B", "mesmo aeroporto"],
    ["14/01/2027 22:50 | CGH > SDU", "Esperava de 3 a 5 partes separadas por |, como em:"],
    ["14/01/2027 22:50 | CGH > SDU | Barra Funda", "embarque > desembarque"],
    ["14/01/2027 22:50 | CGH > SDU | A > B | UMCODIGOGRANDEDEMAIS12345", "código"],
    ["14/01/2020 22:50 | CGH > SDU | A > B", "já passou"],
  ])("recusa %s", (linha, trecho) => {
    const r = lerListaDeOnibus(linha, HOJE);
    expect(r.rascunhos).toEqual([]);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0].linha).toBe(1);
    expect(r.erros[0].mensagem).toContain(trecho);
  });

  it("um erro em qualquer linha não devolve nenhum rascunho, e diz a linha", () => {
    const r = lerListaDeOnibus(
      "14/01/2027 22:50 | CGH > SDU | A > B\n\n99/01/2027 22:50 | CGH > SDU | A > B",
      HOJE,
    );
    expect(r.rascunhos).toEqual([]);
    expect(r.erros.map((e) => e.linha)).toEqual([3]);
  });

  it("recusa a mesma viagem duas vezes na lista e lista vazia", () => {
    const linha = "14/01/2027 22:50 | CGH > SDU | A > B";
    expect(lerListaDeOnibus(`${linha}\n${linha}`, HOJE).erros[0].mensagem).toContain("repetida");
    expect(lerListaDeOnibus("  \n# nada", HOJE).erros[0].mensagem).toContain("Cole pelo menos");
  });

  it("recusa mais de 30 linhas de uma vez", () => {
    const linhas = Array.from(
      { length: 31 },
      (_, i) =>
        `${String((i % 28) + 1).padStart(2, "0")}/0${1 + Math.floor(i / 28)}/2027 22:50 | CGH > SDU | A > B`,
    );
    expect(lerListaDeOnibus(linhas.join("\n"), HOJE).erros[0].mensagem).toContain("30");
  });

  it("reconhece o ônibus que já está cadastrado (mesma rota e mesma partida)", () => {
    const [d] = lerListaDeOnibus("14/01/2027 22:50 | CGH > SDU | A > B", HOJE).rascunhos;
    const salvo = (over: Partial<FlightRow> = {}) =>
      ({
        airline: "BUS",
        origin: "CGH",
        destination: "SDU",
        departs_at: "2027-01-15T01:50:00+00:00",
        ...over,
      }) as FlightRow;
    expect(jaCadastrada(d, [salvo()])).toBe(true);
    expect(jaCadastrada(d, [salvo({ airline: "AD" })])).toBe(false);
    expect(jaCadastrada(d, [salvo({ departs_at: "2027-01-16T01:50:00+00:00" })])).toBe(false);
    expect(jaCadastrada(d, [salvo({ origin: "GRU" })])).toBe(false);
  });
});
