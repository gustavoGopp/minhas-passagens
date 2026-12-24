import { describe, expect, it } from "vitest";
import { situacaoDoLink } from "./situacao";

// Situação do link do calendário no celular, em palavras, no fuso da pessoa.

describe("situacaoDoLink", () => {
  it("ligado e já lido pelo calendário", () => {
    expect(
      situacaoDoLink(
        { created_at: "2026-12-01T13:00:00Z", last_fetched_at: "2026-12-01T17:00:00Z" },
        "America/Sao_Paulo",
      ),
    ).toEqual({
      desde: "Ligado desde ter 01/12.",
      leitura: "Última leitura pelo calendário: ter 01/12 às 14:00.",
    });
  });

  it("ainda não lido", () => {
    expect(
      situacaoDoLink(
        { created_at: "2026-12-01T13:00:00Z", last_fetched_at: null },
        "America/Sao_Paulo",
      ).leitura,
    ).toBe(
      "O calendário ainda não leu o link. Depois de adicionar, o Google Agenda pode levar até um dia.",
    );
  });
});
