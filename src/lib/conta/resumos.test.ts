import { describe, expect, it } from "vitest";
import { faixasDoSilencio, horaCurta, resumoDasIntegracoes, resumoDosAvisos } from "./resumos";

describe("resumo dos avisos em Mais", () => {
  const canais = (telegram: boolean, push: boolean, email: boolean) => ({ telegram, push, email });
  const todos = canais(true, true, true);

  it("diz por onde os avisos chegam: o canal ligado e que pode entregar", () => {
    expect(resumoDosAvisos(todos, canais(true, true, false))).toEqual({
      tom: "ok",
      palavra: "Chegam por Telegram e celular",
    });
    expect(resumoDosAvisos(canais(false, false, true), todos).palavra).toBe("Chegam por e-mail");
    expect(resumoDosAvisos(todos, todos).palavra).toBe("Chegam por Telegram, celular e e-mail");
  });

  it("nenhum canal entrega: problema", () => {
    expect(resumoDosAvisos(canais(true, false, false), canais(false, true, true))).toEqual({
      tom: "problema",
      palavra: "Nenhum aviso chega agora",
    });
  });
});

describe("resumo das integrações em Mais", () => {
  const ok = { status: "active" as const };
  const ia = { ...ok, provider: "anthropic" };
  const preco = { ...ok, provider: "travelpayouts" };
  const ruim = (provider: string) => ({ provider, status: "invalid" as const });

  it("problema vem primeiro", () => {
    expect(resumoDasIntegracoes({ status: "expired" }, [ia])).toEqual({
      tom: "problema",
      palavra: "O acesso ao Gmail expirou",
    });
    expect(resumoDasIntegracoes(ok, [ia, ruim("travelpayouts")])).toEqual({
      tom: "problema",
      palavra: "Uma chave não funciona",
    });
    expect(resumoDasIntegracoes(ok, [ruim("anthropic"), ruim("resend")]).palavra).toBe(
      "2 chaves não funcionam",
    );
  });

  it("sem problema, o que falta: o Gmail, a chave da Anthropic e a fonte de preços", () => {
    expect(resumoDasIntegracoes(null, [])).toEqual({
      tom: "neutro",
      palavra: "Gmail não conectado",
    });
    expect(resumoDasIntegracoes(ok, [preco])).toEqual({
      tom: "neutro",
      palavra: "Falta a chave da Anthropic",
    });
    expect(resumoDasIntegracoes(ok, [ia])).toEqual({
      tom: "neutro",
      palavra: "Falta a chave da fonte de preços",
    });
  });

  it("nada falta: tudo conectado", () => {
    for (const fonte of ["travelpayouts", "serpapi"])
      expect(resumoDasIntegracoes(ok, [ia, { ...ok, provider: fonte }])).toEqual({
        tom: "ok",
        palavra: "Tudo conectado",
      });
  });
});

describe("barra do silêncio", () => {
  it("atravessa a meia-noite: dois pedaços", () => {
    expect(faixasDoSilencio("23:00", "07:00")).toEqual([
      { inicio: 0, fim: 7 / 24 },
      { inicio: 23 / 24, fim: 1 },
    ]);
  });

  it("dentro do mesmo dia: um pedaço", () => {
    expect(faixasDoSilencio("12:00", "18:00")).toEqual([{ inicio: 0.5, fim: 0.75 }]);
  });

  it("meia-noite em ponto, começo igual ao fim e campo vazio", () => {
    expect(faixasDoSilencio("00:00", "06:00")).toEqual([{ inicio: 0, fim: 0.25 }]);
    expect(faixasDoSilencio("22:00", "00:00")).toEqual([{ inicio: 22 / 24, fim: 1 }]);
    expect(faixasDoSilencio("08:00", "08:00")).toEqual([]);
    expect(faixasDoSilencio("", "07:00")).toEqual([]);
  });

  it("hora curta", () => {
    expect(horaCurta("23:00:00")).toBe("23h");
    expect(horaCurta("07:30")).toBe("7h30");
  });
});
