// "App mais simples" (exemplos aprovados em 26/12/2026): salvar "Sua rotina" e anotar as
// telas abertas, contra o Supabase local.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, entrarComo, instalarRedeFalsa, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return { getCurrentUser: async () => usuarioDaSessao() };
});

const { salvarRotinaAction } = await import("@/app/(app)/app/ajustes/rotina/actions");
const { POST } = await import("@/app/api/tela/route");

const pessoas: PessoaTeste[] = [];
beforeAll(() => instalarRedeFalsa({}));
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});
async function pessoa() {
  const p = await novaPessoa("rotina");
  pessoas.push(p);
  entrarComo(p);
  const { error } = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id);
  expect(error).toBeNull();
  return p;
}

const DOMINGO = { weekday: 0, from: "12:00", to: "23:59" };
const SEGUNDA = { weekday: 1, from: "00:00", to: "08:00" };
const QUINTA = { weekday: 4, from: "18:00", to: "23:59" };
const ESCRITA = {
  ida: { origin: "SDU", destination: "CGH", slots: [DOMINGO, SEGUNDA] },
  volta: { origin: "CGH", destination: "SDU", slots: [QUINTA] },
  teto: "250",
  aceita: "260",
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
};
async function salvar(rotina: unknown) {
  const fd = new FormData();
  fd.set("rotina", JSON.stringify(rotina));
  try {
    return await salvarRotinaAction({}, fd);
  } catch (e) {
    return (e as Error).message;
  }
}
async function monitores(p: PessoaTeste) {
  const { data, error } = await admin()
    .from("price_monitors")
    .select("id, name, kind, origin, rule, horizon_weeks, target_cents, margin_cents, active")
    .eq("user_id", p.id)
    .order("created_at");
  expect(error).toBeNull();
  return data ?? [];
}

describe("Sua rotina", () => {
  it("exemplos 1, 5 e 6: nasce com 21 semanas; mudar o teto e a volta mantém os mesmos monitores", async () => {
    const p = await pessoa();
    expect(await salvar(ESCRITA)).toBe("REDIRECT /app/ajustes?salvo=1");
    const antes = await monitores(p);
    expect(antes.map((m) => [m.origin, m.horizon_weeks, m.target_cents, m.margin_cents])).toEqual([
      ["SDU", 21, 25000, 1000],
      ["CGH", 21, 25000, 1000],
    ]);
    const volta = { ...ESCRITA.volta, slots: [{ ...QUINTA, weekday: 3 }] };
    await salvar({ ...ESCRITA, volta, teto: "230", aceita: "" });
    const depois = await monitores(p);
    expect(depois.map((m) => m.id)).toEqual(antes.map((m) => m.id));
    expect(depois.map((m) => m.target_cents)).toEqual([23000, 23000]);
    expect(depois[1].rule).toEqual({ kind: "weekly", slots: volta.slots });
  });

  it("exemplo 8: o monitor repetido desliga, sem ser apagado, e guarda os preços vistos", async () => {
    const p = await pessoa();
    await salvar(ESCRITA);
    const domingo = new Date(Date.now() + 14 * 86_400_000);
    domingo.setUTCDate(domingo.getUTCDate() + ((7 - domingo.getUTCDay()) % 7));
    const dia = domingo.toISOString().slice(0, 10);
    const { data: repetido, error } = await admin()
      .from("price_monitors")
      .insert({
        user_id: p.id,
        kind: "dates",
        origin: "SDU",
        destination: "CGH",
        rule: { kind: "dates", ranges: [{ start: dia, end: dia, from: "12:00", to: "23:59" }] },
        target_cents: 25000,
        airlines: ESCRITA.airlines,
        provider: "travelpayouts",
        frequency: "daily",
        active: true,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    const check = await admin()
      .from("price_checks")
      .insert({ monitor_id: repetido!.id, user_id: p.id, provider: "travelpayouts" });
    expect(check.error).toBeNull();
    await salvar(ESCRITA);
    const linha = (await monitores(p)).find((m) => m.id === repetido!.id);
    expect(linha?.active).toBe(false);
    const { count } = await admin()
      .from("price_checks")
      .select("id", { count: "exact", head: true })
      .eq("monitor_id", repetido!.id);
    expect(count).toBe(1);
  });

  it("o que não dá para entender é recusado com a frase, sem gravar nada", async () => {
    const p = await pessoa();
    expect(await salvar({ ...ESCRITA, teto: "duzentos" })).toEqual({
      error: expect.stringMatching(/^Teto: /),
    });
    expect(await salvar({ ...ESCRITA, ida: { ...ESCRITA.ida, origin: "CGH" } })).toEqual({
      error: "A ida precisa sair de Rio de Janeiro, onde você mora.",
    });
    expect(await monitores(p)).toEqual([]);
  });
});

describe("telas abertas (exemplo 12)", () => {
  const abrir = (tela: string, cabecalhos: Record<string, string> = {}) =>
    POST(
      new NextRequest("http://127.0.0.1:3000/api/tela", {
        method: "POST",
        body: tela,
        headers: cabecalhos,
      }),
    );
  it("guarda só o nome e o dia, uma vez por dia; nome desconhecido e outro site não contam", async () => {
    const p = await pessoa();
    expect((await abrir("viagens")).status).toBe(204);
    expect((await abrir("viagens")).status).toBe(204);
    expect((await abrir("/app/passagens/123")).status).toBe(400);
    expect((await abrir("dinheiro", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    const { data } = await p.cliente.from("telas_abertas").select("tela, dia");
    expect(data).toEqual([{ tela: "viagens", dia: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }]);
  });
});
