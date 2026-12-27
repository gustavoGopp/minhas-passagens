// A comparação de duas semanas entre agência e companhia (última entrega, aprovada pelo dono em
// 27/12/2026), com o banco de verdade e a SerpApi falsa. O que comparar: src/lib/vendas/comparar.test.ts.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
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
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
const { compararVendasDoDia } = await import("@/lib/vendas/motor");
const { saveIntegration } = await import("@/lib/integrations/repo");

const fonte = { saldo: 250 as number | null, status: 200 };
const pessoas: PessoaTeste[] = [];

const opcao = (book_with: string, price: number, airline = false) => ({
  together: {
    book_with,
    price,
    airline,
    booking_request: { url: "https://www.google.com/travel/clk/f", post_data: "u=x" },
  },
});

beforeAll(() =>
  instalarRedeFalsa({
    "serpapi.com": (url: URL) => {
      if (url.pathname === "/account.json") return json({ total_searches_left: fonte.saldo });
      if (fonte.status !== 200) return json({ error: "fora do ar" }, fonte.status);
      return json({
        booking_options: [opcao("Gol", 300, true), opcao("Decolar", 270), opcao("123Milhas", 240)],
      });
    },
  }),
);
beforeEach(async () => {
  Object.assign(fonte, { saldo: 250, status: 200 });
  rede.chamadas = [];
  await admin().from("app_config").delete().eq("key", "vendas_last_run");
  for (const p of pessoas.splice(0)) await admin().auth.admin.deleteUser(p.id);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

/** 9h em Brasília do dia `n` de janeiro de 2027. */
const dia = (n: number) => `2027-01-${String(n).padStart(2, "0")}`;
const as9 = (n: number) => `${dia(n)}T12:00:00Z`;
const rodar = (n: number, over: { ocupado?: boolean; now?: string } = {}) =>
  compararVendasDoDia(admin(), over.now ?? as9(n), {
    ocupado: over.ocupado ?? false,
    prazo: Date.now() + 60_000,
  });
const buscas = () => rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"));

async function pessoa() {
  const p = await novaPessoa("vendas");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  const db = admin();
  await db.from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", p.id);
  const m = await db
    .from("price_monitors")
    .insert({
      user_id: p.id,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "08:00" }] },
      target_cents: 25000,
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  return { p, monitor: m.data!.id as string };
}
async function preco(
  { p, monitor }: Awaited<ReturnType<typeof pessoa>>,
  flight_date: string,
  over: Record<string, unknown> = {},
) {
  const { error } = await admin()
    .from("price_observations")
    .insert({
      user_id: p.id,
      monitor_id: monitor,
      origin: "SDU",
      destination: "CGH",
      flight_date,
      departs_local: `${flight_date}T07:10`,
      airline: "G3",
      flight_number: "G3 1001",
      price_cents: 30000,
      provider: "serpapi",
      observed_at: as9(5),
      ...over,
    });
  expect(error).toBeNull();
}
const vendas = async (p: PessoaTeste) =>
  (await p.cliente.from("google_do_dia").select("*").not("vendas", "is", null)).data ?? [];

it("compara o voo mais barato de hoje, conta a busca e não apaga os preços do dia", async () => {
  const ana = await pessoa();
  await preco(ana, "2027-03-01");
  // Mais baratos, mas não servem: fonte grátis, com conexão, sem número e de ontem.
  await preco(ana, "2027-03-08", { price_cents: 100, provider: "travelpayouts" });
  await preco(ana, "2027-03-15", { price_cents: 100, transfers: 1 });
  await preco(ana, "2027-03-22", { price_cents: 100, flight_number: null });
  await preco(ana, "2027-03-29", { price_cents: 100, observed_at: as9(3) });
  const linha = { user_id: ana.p.id, origin: "SDU", destination: "CGH", flight_date: "2027-03-01" };
  await admin()
    .from("google_do_dia")
    .insert({ ...linha, visto_em: dia(5), menor_cents: 29000 });

  await rodar(5);
  expect(await vendas(ana.p)).toMatchObject([
    {
      flight_date: "2027-03-01",
      visto_em: dia(5),
      menor_cents: 29000,
      vendas: {
        voo: "G31001",
        companhia_cents: 30000,
        agencia: "123Milhas",
        agencia_cents: 24000,
        segura: "Decolar",
        segura_cents: 27000,
      },
    },
  ]);
  const contadas = await admin().from("buscas_de_compra").select("motivo").eq("user_id", ana.p.id);
  // "conferir" abriria as 4 semanas da compra de mentira.
  expect(contadas.data).toEqual([{ motivo: "abrir" }]);

  // Uma vez por dia; no dia seguinte, a mesma data não se repete.
  await rodar(5, { now: "2027-01-05T15:00:00Z" });
  await rodar(6);
  expect(buscas()).toHaveLength(1);
});

it("para depois de 14 comparações, e no fim de janeiro", async () => {
  const ana = await pessoa();
  await preco(ana, "2027-03-01", { observed_at: as9(20) });
  await admin()
    .from("google_do_dia")
    .insert(
      Array.from({ length: 14 }, (_, i) => ({
        user_id: ana.p.id,
        origin: "SDU",
        destination: "CGH",
        flight_date: `2027-04-${10 + i}`,
        visto_em: dia(5 + i),
        vendas: { voo: "G31001" },
      })),
    );
  await rodar(20);
  expect(buscas()).toHaveLength(0);

  const beto = await pessoa();
  await preco(beto, "2027-03-01", { observed_at: "2027-02-01T11:00:00Z" });
  await rodar(0, { now: "2027-02-01T12:00:00Z" });
  expect(buscas()).toHaveLength(0);
});

it("não gasta busca antes das 8h, com checagem no ciclo, nem com pouca sobra no mês", async () => {
  const ana = await pessoa();
  await preco(ana, "2027-03-01");
  await rodar(5, { now: "2027-01-05T10:30:00Z" });
  await rodar(5, { ocupado: true });
  fonte.saldo = 20;
  await rodar(5);
  expect(buscas()).toHaveLength(0);
});

it("se o Google falha, nada é guardado e a falha fica no registro", async () => {
  const ana = await pessoa();
  await preco(ana, "2027-03-01");
  fonte.status = 500;
  await expect(rodar(5)).resolves.toBeUndefined();
  expect(await vendas(ana.p)).toEqual([]);
  const { data } = await admin()
    .from("registro_falhas")
    .select("id")
    .eq("origem", "vendas:comparar");
  expect(data!.length).toBeGreaterThan(0);
  await admin().from("registro_falhas").delete().eq("origem", "vendas:comparar");
});
