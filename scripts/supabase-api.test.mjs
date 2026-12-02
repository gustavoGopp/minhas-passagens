import { describe, expect, it } from "vitest";
import { TENTATIVAS_429, pedir } from "./supabase-api.mjs";

// Respostas falsas da API de gestão do Supabase, na ordem em que chegam.
function apiFalsa(respostas) {
  const chamadas = [];
  const fetch = async (url, init) => {
    chamadas.push({ url, init });
    const r = respostas[Math.min(chamadas.length - 1, respostas.length - 1)];
    if (r instanceof Error) throw r;
    return new Response(r.corpo ?? "", { status: r.status, headers: r.headers ?? {} });
  };
  const esperas = [];
  const esperar = async (ms) => {
    esperas.push(ms);
  };
  return { fetch, esperar, chamadas, esperas };
}

const opcoes = (api) => ({ token: "t", fetch: api.fetch, esperar: api.esperar });

describe("pedido à API do Supabase", () => {
  it("429, 429 e depois 200: tenta de novo, com espera crescente, e devolve a resposta", async () => {
    const api = apiFalsa([{ status: 429 }, { status: 429 }, { status: 200, corpo: "[1]" }]);
    await expect(pedir("POST", "/x", { a: 1 }, opcoes(api))).resolves.toEqual([1]);
    expect(api.chamadas).toHaveLength(3);
    expect(api.esperas).toHaveLength(2);
    expect(api.esperas[1]).toBeGreaterThan(api.esperas[0]);
  });

  it("respeita o Retry-After do Supabase quando ele diz quanto esperar", async () => {
    const api = apiFalsa([
      { status: 429, headers: { "retry-after": "7" } },
      { status: 200, corpo: "null" },
    ]);
    await pedir("GET", "/x", undefined, opcoes(api));
    expect(api.esperas).toEqual([7000]);
  });

  it("429 sempre: para depois do limite de tentativas, com mensagem clara", async () => {
    const api = apiFalsa([{ status: 429, corpo: "ThrottlerException: Too Many Requests" }]);
    await expect(pedir("POST", "/x", {}, opcoes(api))).rejects.toThrow(
      /429.*pedidos demais.*tentativas/,
    );
    expect(api.chamadas).toHaveLength(TENTATIVAS_429);
  });

  it("erro 500 não é repetido: o mesmo arquivo aplica migrações", async () => {
    const api = apiFalsa([
      { status: 500, corpo: "erro" },
      { status: 200, corpo: "[]" },
    ]);
    await expect(pedir("POST", "/x", {}, opcoes(api))).rejects.toThrow(/500/);
    expect(api.chamadas).toHaveLength(1);
    expect(api.esperas).toHaveLength(0);
  });

  it("tempo esgotado ou rede caída não é repetido", async () => {
    const api = apiFalsa([new Error("The operation was aborted due to timeout")]);
    await expect(pedir("POST", "/x", {}, opcoes(api))).rejects.toThrow(/timeout/);
    expect(api.chamadas).toHaveLength(1);
  });
});
