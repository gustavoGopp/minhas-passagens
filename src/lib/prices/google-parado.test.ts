import { describe, expect, it } from "vitest";
import {
  avisoDoGoogleParado,
  CHAVE_RECUSADA,
  COTA_DO_MES,
  fraseDoGoogleParado,
  googleParado,
  type EventoDoGoogle,
} from "./google-parado";

// Tabela 1, aprovada pelo dono em 23/12/2026 (issue 119). Mudar uma linha pede a aprovação dele.
const AGORA = "2026-12-20T15:00:00Z";
const ev = (dia: number, buscas: number, motivo: string | null = null): EventoDoGoogle => ({
  em: `2026-12-${String(dia).padStart(2, "0")}T10:00:00Z`,
  buscas,
  motivo,
});
const situacao = (eventos: EventoDoGoogle[], now = AGORA, chaveSalvaEm = "2026-11-01T00:00:00Z") =>
  googleParado({ eventos, now, chaveSalvaEm });

describe("tabela 1: limite do Google", () => {
  it("linha 1: 200 de 240 buscas: nada", () => {
    expect(situacao([ev(19, 200)])).toBeNull();
    expect(situacao([])).toBeNull();
  });

  it("linha 2: as 240 acabaram no dia 20: frase em Preços e um aviso, com chave do mês", () => {
    for (const eventos of [[ev(20, 240)], [ev(19, 239), ev(20, 0, COTA_DO_MES)]]) {
      const g = situacao(eventos);
      expect(g && fraseDoGoogleParado(g)).toBe(
        "Google Flights parado até 01/01: acabaram as buscas do mês. A fonte grátis continua.",
      );
      expect(avisoDoGoogleParado(g, AGORA)).toMatchObject({
        key: "google-cota:2026-12",
        title: "Google Flights parado até 01/01",
      });
    }
  });

  it("linha 2: a última busca do mês e a sobra sem vaga na mesma checagem contam como parado", () => {
    expect(situacao([ev(20, 1), ev(20, 0, COTA_DO_MES)])?.tipo).toBe("cota");
  });

  it("linha 3: virou o mês (nenhum acontecimento novo) ou a busca voltou: o aviso some", () => {
    expect(situacao([], "2027-01-01T00:05:00Z")).toBeNull();
    expect(situacao([ev(10, 0, COTA_DO_MES), ev(15, 1)])).toBeNull();
  });

  it("linha 4: chave recusada: frase em Preços e nenhum aviso; some com uma chave nova", () => {
    const g = situacao([ev(18, 1), ev(19, 0, CHAVE_RECUSADA)]);
    expect(g && fraseDoGoogleParado(g)).toBe(
      "O Google Flights recusou a chave. Confira em Mais → Integrações.",
    );
    expect(avisoDoGoogleParado(g, AGORA)).toBeNull();
    expect(situacao([ev(19, 0, CHAVE_RECUSADA)], AGORA, "2026-12-19T12:00:00Z")).toBeNull();
  });

  it("linha 5: uma busca falhou: nada na tela, e não esconde uma situação anterior", () => {
    expect(situacao([ev(18, 1), ev(19, 1, "falha na consulta")])).toBeNull();
    expect(situacao([ev(18, 0, CHAVE_RECUSADA), ev(19, 0, "saldo desconhecido")])?.tipo).toBe(
      "chave",
    );
  });
});
