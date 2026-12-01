import { describe, expect, it } from "vitest";
import {
  alvoEmPalavras,
  diaEHora,
  frequenciaEmPalavras,
  notasDoPreco,
  ultimaChecagemEmPalavras,
} from "./detalhe";

// Textos da tela de um monitor (repaginação de Preços, parte 3): sem jargão
// ("requisições", "provedor", "± R$"), datas com o dia da semana.

const monitor = {
  target_cents: 25000,
  margin_cents: 5000,
  margin_pct: null,
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
  max_duration_min: null,
};

describe("diaEHora", () => {
  it("dia da semana curto, data e hora", () => {
    expect(diaEHora("2026-12-07", "06:10")).toBe("seg 07/12 às 06:10");
    expect(diaEHora("2026-12-07")).toBe("seg 07/12");
  });
});

describe("alvoEmPalavras", () => {
  it("alvo e até onde avisa 'perto do alvo', companhias e conexão", () => {
    expect(alvoEmPalavras(monitor)).toBe(
      "Alvo R$ 250; avisa “perto do alvo” até R$ 300 · Azul, Gol e LATAM · só direto",
    );
  });

  it("sem margem, todas as companhias, com conexão e duração", () => {
    expect(
      alvoEmPalavras({
        ...monitor,
        margin_cents: null,
        airlines: [],
        allow_connections: true,
        max_duration_min: 180,
      }),
    ).toBe("Alvo R$ 250 · Todas as companhias · com conexão · até 180 min de voo");
  });

  it("margem em porcentagem vira reais", () => {
    expect(alvoEmPalavras({ ...monitor, margin_cents: null, margin_pct: 10 })).toContain(
      "avisa “perto do alvo” até R$ 275",
    );
  });
});

describe("frequenciaEmPalavras", () => {
  it("ligado: quando checa, por quanto tempo e a próxima checagem no fuso da pessoa", () => {
    expect(
      frequenciaEmPalavras(
        {
          frequency: "daily",
          horizon_weeks: 8,
          active: true,
          next_check_at: "2026-12-02T10:05:00Z",
        },
        "America/Sao_Paulo",
      ),
    ).toBe("Checa todo dia às 7h, pelas próximas 8 semanas. Próxima checagem: qua 02/12 às 07:05.");
  });

  it("pausado: diz que está pausado", () => {
    expect(
      frequenciaEmPalavras(
        { frequency: "weekly", horizon_weeks: 1, active: false, next_check_at: null },
        "America/Sao_Paulo",
      ),
    ).toBe("Checa toda segunda às 7h, pela próxima semana. Pausado.");
  });
});

describe("ultimaChecagemEmPalavras", () => {
  it("quando foi e quantas datas tiveram preço nas janelas", () => {
    expect(
      ultimaChecagemEmPalavras(
        { checked_at: "2026-12-01T19:09:00Z", dates_matched: 6, target_dates: 16 },
        "America/Sao_Paulo",
      ),
    ).toBe("Última checagem: ter 01/12 às 16:09. 6 de 16 datas com preço nos seus horários.");
  });

  it("uma data só", () => {
    expect(
      ultimaChecagemEmPalavras(
        { checked_at: "2026-12-01T19:09:00Z", dates_matched: 1, target_dates: 1 },
        "America/Sao_Paulo",
      ),
    ).toBe("Última checagem: ter 01/12 às 16:09. 1 de 1 data com preço nos seus horários.");
  });
});

describe("notasDoPreco", () => {
  it("feriado perto e ônibus no dia viram notas em palavras", () => {
    expect(notasDoPreco({ feriadoPerto: true, onibus: true, noAlvo: true })).toEqual([
      "Feriado perto: o preço tende a subir e fica fora da média de 30 dias.",
      "Você tem ônibus nesse dia: vale trocar.",
    ]);
    expect(notasDoPreco({ feriadoPerto: false, onibus: true, noAlvo: false })).toEqual([
      "Você tem ônibus nesse dia.",
    ]);
    expect(notasDoPreco({ feriadoPerto: false, onibus: false, noAlvo: true })).toEqual([]);
  });
});
