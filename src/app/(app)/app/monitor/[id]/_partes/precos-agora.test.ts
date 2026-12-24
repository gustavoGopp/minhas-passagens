import { describe, expect, it } from "vitest";
import { precosAgoraEmPalavras } from "./precos-agora";

// M5 da auditoria de telas: o monitor que falhou não diz "Ainda não houve checagem".
const tz = "America/Sao_Paulo";
const comPreco = { checked_at: "2026-11-30T11:00:00Z", dates_matched: 6, target_dates: 16 };

describe("frase de “Preços agora” no monitor", () => {
  it("checagem que deu certo: como antes", () => {
    expect(
      precosAgoraEmPalavras({ falhou: false, checadoEm: null, ultimaComPreco: comPreco }, tz),
    ).toBe("Última checagem: seg 30/11 às 08:00. 6 de 16 datas com preço nos seus horários.");
  });

  it("monitor novo, sem nenhuma checagem: como antes", () => {
    expect(
      precosAgoraEmPalavras({ falhou: false, checadoEm: null, ultimaComPreco: null }, tz),
    ).toBe("Ainda não houve checagem.");
  });

  it("falhou e nunca deu certo: diz quando falhou e que não há preço novo", () => {
    expect(
      precosAgoraEmPalavras(
        { falhou: true, checadoEm: "2026-12-03T14:16:00Z", ultimaComPreco: null },
        tz,
      ),
    ).toBe("A última checagem, em qui 03/12 às 11:16, falhou. Nenhum preço novo.");
  });

  it("falhou depois de uma que deu certo: diz de quando são os preços mostrados", () => {
    expect(
      precosAgoraEmPalavras(
        { falhou: true, checadoEm: "2026-12-03T14:16:00Z", ultimaComPreco: comPreco },
        tz,
      ),
    ).toBe(
      "A última checagem, em qui 03/12 às 11:16, falhou. Nenhum preço novo. Os preços abaixo são da checagem de seg 30/11 às 08:00.",
    );
  });

  it("falhou sem a hora gravada: não inventa a hora", () => {
    expect(precosAgoraEmPalavras({ falhou: true, checadoEm: null, ultimaComPreco: null }, tz)).toBe(
      "A última checagem falhou. Nenhum preço novo.",
    );
  });
});

describe("só voos que já partiram", () => {
  const ultimaComPreco = {
    checked_at: "2026-12-01T19:09:00Z",
    dates_matched: 1,
    target_dates: 16,
  };
  const frase = (falhou: boolean) =>
    precosAgoraEmPalavras(
      { falhou, checadoEm: "2026-12-02T10:05:00Z", ultimaComPreco, jaPartiram: true },
      "America/Sao_Paulo",
    );

  it("diz por que não há preço na lista", () => {
    expect(frase(false)).toBe(
      "Última checagem: ter 01/12 às 16:09. 1 de 16 datas com preço nos seus horários. Esses voos já partiram.",
    );
  });

  it("com a última checagem falhando, não promete preços abaixo", () => {
    expect(frase(true)).not.toContain("Os preços abaixo");
  });
});
