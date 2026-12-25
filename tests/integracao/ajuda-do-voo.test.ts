// "Compra protegida" (tabela aprovada em 24/12/2026), linhas 12 e 13: o botão "Ver próximos
// voos" contra o Supabase local, com a SerpApi falsa. As contas estão em
// src/lib/protecao/buscar-voos.test.ts.
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  admin,
  entrarComo,
  instalarRedeFalsa,
  json,
  novaPessoa,
  rede,
  type PessoaTeste,
} from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return { getCurrentUser: async () => usuarioDaSessao() };
});

const { proximosVoosAction } = await import("@/app/(app)/app/passagens/[id]/ajuda/actions");
const { saveIntegration } = await import("@/lib/integrations/repo");

const pessoas: PessoaTeste[] = [];
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

const sai = new Date(Date.now() + 10 * 86_400_000).toISOString();
const dia = new Date(Date.parse(sai) - 3 * 3_600_000).toISOString().slice(0, 10);

function serpapi() {
  instalarRedeFalsa({
    "serpapi.com": (c) =>
      json(
        c.pathname === "/account.json"
          ? { total_searches_left: 100 }
          : {
              best_flights: [
                {
                  flights: [
                    {
                      departure_airport: { id: "CGH", time: `${dia} 23:55` },
                      arrival_airport: { id: "SDU" },
                      flight_number: "G3 1000",
                    },
                  ],
                  price: 480,
                },
              ],
            },
      ),
  });
}
async function pessoa(chave: boolean) {
  const p = await novaPessoa("ajuda");
  pessoas.push(p);
  entrarComo(p);
  if (chave) await saveIntegration(p.id, "serpapi", "chave-ficticia", true);
  const b = await admin()
    .from("bookings")
    .insert({ user_id: p.id, locator: "TESTE1", airline: "AD" })
    .select("id")
    .single();
  const f = await admin()
    .from("flights")
    .insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "AD",
      origin: "CGH",
      destination: "SDU",
      departs_at: sai,
    })
    .select("id")
    .single();
  expect(f.error).toBeNull();
  return { p, passagem: b.data!.id as string, voo: f.data!.id as string };
}
const buscar = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  return proximosVoosAction({}, f);
};

describe("Ver próximos voos", () => {
  it("mostra hora, companhia e preço", async () => {
    serpapi();
    const { passagem, voo } = await pessoa(true);
    const r = await buscar({ passagem, voo });
    expect(r.linhas).toEqual([expect.objectContaining({ hora: "23:55", quem: "Gol G3 1000" })]);
  });

  it("sem a chave, diz o que falta e não chama ninguém", async () => {
    serpapi();
    const { passagem, voo } = await pessoa(false);
    expect(await buscar({ passagem, voo })).toMatchObject({ semChave: true });
    expect(rede.para("serpapi.com")).toEqual([]);
  });

  it("voo de outra pessoa: recusado, sem gastar busca", async () => {
    serpapi();
    const ana = await pessoa(true);
    await pessoa(true);
    const r = await buscar({ passagem: ana.passagem, voo: ana.voo });
    expect(r.linhas).toBeUndefined();
    expect(r.erro).toContain("Não achei esse voo");
    expect(rede.para("serpapi.com")).toEqual([]);
  });
});
