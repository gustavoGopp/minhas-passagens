import { describe, expect, it } from "vitest";
import {
  deveMarcarLeitura,
  feedUrl,
  hashFeedToken,
  newFeedToken,
  parseFeedParam,
  webcalUrl,
} from "./link";

// Link secreto do calendário no celular: 32 bytes aleatórios; o banco guarda só o
// sha256. O endereço aceita o link com ou sem ".ics" e recusa o que não tem o formato.

describe("link do calendário", () => {
  it("token novo: 43 caracteres de base64url, diferente a cada vez", () => {
    const a = newFeedToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newFeedToken()).not.toBe(a);
  });

  it("impressão digital: sha256 em hexadecimal, sempre a mesma para o mesmo token", () => {
    const t = newFeedToken();
    expect(hashFeedToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashFeedToken(t)).toBe(hashFeedToken(t));
    expect(hashFeedToken(t)).not.toContain(t);
  });

  it("aceita o token com ou sem .ics; recusa formato errado", () => {
    const t = newFeedToken();
    expect(parseFeedParam(t)).toBe(t);
    expect(parseFeedParam(`${t}.ics`)).toBe(t);
    for (const ruim of ["", "abc", `${t}x`, `${t}.txt`, `../${t}`, `${t.slice(0, 42)}%`]) {
      expect(parseFeedParam(ruim)).toBeNull();
    }
  });

  it("endereço do calendário", () => {
    expect(feedUrl("https://app.example.com", "abc")).toBe(
      "https://app.example.com/api/calendario/abc.ics",
    );
  });

  it("marca a última leitura no máximo uma vez por hora", () => {
    const agora = "2026-12-01T12:00:00.000Z";
    expect(deveMarcarLeitura(null, agora)).toBe(true);
    expect(deveMarcarLeitura("2026-12-01T11:30:00.000Z", agora)).toBe(false);
    expect(deveMarcarLeitura("2026-12-01T11:00:00.000Z", agora)).toBe(true);
  });
});

describe("webcalUrl", () => {
  it("troca https por webcal, para o iPhone e o Mac abrirem a assinatura", () => {
    expect(webcalUrl("https://app.example.com/api/calendario/abc.ics")).toBe(
      "webcal://app.example.com/api/calendario/abc.ics",
    );
    expect(webcalUrl("http://127.0.0.1:3000/api/calendario/abc.ics")).toBe(
      "webcal://127.0.0.1:3000/api/calendario/abc.ics",
    );
  });
});
