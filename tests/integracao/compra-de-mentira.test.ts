// A rodada diária da compra de mentira (regras aprovadas pelo dono em 24/12/2026, exemplos em
// src/lib/mentira/regras.test.ts), com o banco de verdade e a SerpApi falsa.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const { runTick } = await import("@/lib/jobs/tick");
const { saveIntegration } = await import("@/lib/integrations/repo");

// Segunda, 01/03/2027, 9h em Brasília. Segunda 03/05: 9 semanas à frente.
const AGORA = "2027-03-01T12:00:00Z";
const SEGUNDA = "2027-05-03";
const fonte = {
  preco: 240,
  saldo: 250 as number | null,
  status: 200,
  /** Preço de uma data só, em reais. */
  porData: {} as Record<string, number>,
};

const pessoas: PessoaTeste[] = [];
beforeAll(() =>
  instalarRedeFalsa({
    "serpapi.com": (url: URL) => {
      if (url.pathname === "/account.json") return json({ total_searches_left: fonte.saldo });
      if (fonte.status !== 200) return json({ error: "fora do ar" }, fonte.status);
      const data = url.searchParams.get("outbound_date");
      const voo = (hora: string, numero: string, price: number) => ({
        flights: [
          {
            departure_airport: { id: "SDU", time: `${data} ${hora}` },
            arrival_airport: { id: "CGH", time: `${data} 23:00` },
            flight_number: numero,
          },
        ],
        total_duration: 65,
        price,
      });
      // O das 15h é mais barato, mas está fora do horário do monitor.
      return json({
        best_flights: [
          voo("07:10", "G3 1001", fonte.porData[data ?? ""] ?? fonte.preco),
          voo("15:00", "G3 9", 90),
        ],
      });
    },
  }),
);
beforeEach(async () => {
  Object.assign(fonte, { preco: 240, saldo: 250, status: 200, porData: {} });
  rede.chamadas = [];
  await admin().from("app_config").delete().eq("key", "mentira_last_run");
  // Uma pessoa por teste: a rodada passa por todas as que têm chave.
  for (const p of pessoas.splice(0)) await admin().auth.admin.deleteUser(p.id);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

/** Pessoa do Rio com um monitor de segunda cedo e R$ 240 visto hoje para 03/05. */
async function pessoa(over: Record<string, unknown> = {}) {
  const p = await novaPessoa("mentira");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  const db = admin();
  const casa = await db.from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", p.id);
  expect(casa.error).toBeNull();
  const m = await db
    .from("price_monitors")
    .insert({
      user_id: p.id,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "08:00" }] },
      target_cents: 25000,
      margin_cents: 5000,
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
      ...over,
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  await preco(p.id, m.data!.id, SEGUNDA);
  return p;
}
async function preco(user_id: string, monitor_id: string, flight_date: string, cents = 24000) {
  const { error } = await admin()
    .from("price_observations")
    .insert({
      monitor_id,
      user_id,
      flight_date,
      departs_local: `${flight_date}T07:10`,
      airline: "G3",
      price_cents: cents,
      provider: "travelpayouts",
      observed_at: AGORA,
    });
  expect(error).toBeNull();
}
const linhas = async (tabela: "compras_de_mentira" | "buscas_de_compra", p: PessoaTeste) => {
  const { data, error } = await p.cliente.from(tabela).select("*");
  expect(error).toBeNull();
  return data ?? [];
};
const ciclo = (now = AGORA) => runTick({ now, recordTick: false });
const buscas = () => rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"));

describe("compra de mentira", () => {
  it("confere no Google, anota o voo no horário do monitor e não repete", async () => {
    const p = await pessoa();
    await ciclo();
    const compras = await linhas("compras_de_mentira", p);
    expect(compras).toHaveLength(1);
    expect(compras[0]).toMatchObject({
      de: "Rio de Janeiro",
      para: "São Paulo",
      dia: SEGUNDA,
      departs_local: `${SEGUNDA}T07:10`,
      flight_number: "G3 1001",
      price_cents: 24000,
      teto_cents: 25000,
    });
    expect(await linhas("buscas_de_compra", p)).toHaveLength(1);
    await ciclo("2027-03-01T12:05:00Z");
    await ciclo("2027-03-02T12:00:00Z");
    expect(buscas()).toHaveLength(1);
    expect(await linhas("compras_de_mentira", p)).toHaveLength(1);
  });

  it("preço velho: não se confirma, não anota, e tenta de novo no dia seguinte", async () => {
    const p = await pessoa();
    fonte.preco = 275;
    await ciclo();
    await ciclo("2027-03-01T15:00:00Z");
    expect(await linhas("compras_de_mentira", p)).toEqual([]);
    expect(buscas()).toHaveLength(1);
    fonte.preco = 245;
    await ciclo("2027-03-02T12:00:00Z");
    expect((await linhas("compras_de_mentira", p))[0]).toMatchObject({ price_cents: 24500 });
  });

  it("dois voos parecidos: o preço novo da preferida refaz a conta dos R$ 30", async () => {
    // Domingo a R$ 220 e segunda a R$ 240, vistas; na hora, a segunda está a R$ 251.
    const p = await pessoa({
      rule: {
        kind: "weekly",
        slots: [0, 1].map((weekday) => ({ weekday, from: "06:00", to: "08:00" })),
      },
      target_cents: 26000,
    });
    const m = await admin().from("price_monitors").select("id").eq("user_id", p.id).single();
    await preco(p.id, m.data!.id, "2027-05-02", 22000);
    fonte.porData = { "2027-05-02": 220, [SEGUNDA]: 251 };
    await ciclo();
    expect(buscas().map((c) => new URL(c.url).searchParams.get("outbound_date"))).toEqual([
      SEGUNDA,
      "2027-05-02",
    ]);
    expect(await linhas("compras_de_mentira", p)).toMatchObject([
      { dia: "2027-05-02", departs_local: "2027-05-02T07:10", price_cents: 22000 },
    ]);
  });

  it("Google fora do ar: nada anotado, a busca fica contada", async () => {
    const p = await pessoa();
    fonte.status = 500;
    await ciclo();
    expect(await linhas("compras_de_mentira", p)).toEqual([]);
    expect(await linhas("buscas_de_compra", p)).toHaveLength(1);
  });

  it("antes das 8h, sem sobra de buscas, ou sem saber o saldo: não busca", async () => {
    await pessoa();
    await ciclo("2027-03-01T10:55:00Z");
    fonte.saldo = 150;
    await ciclo();
    fonte.saldo = null;
    await ciclo("2027-03-02T12:00:00Z");
    expect(buscas()).toEqual([]);
  });

  it("trecho resolvido (compra de ônibus ou Não viajo): nada", async () => {
    const p = await pessoa();
    const db = admin();
    const marca = { user_id: p.id, de: "Rio de Janeiro", para: "São Paulo", dia: SEGUNDA };
    expect((await db.from("trechos_sem_viagem").insert(marca)).error).toBeNull();
    await ciclo();
    expect(buscas()).toEqual([]);

    await db.from("trechos_sem_viagem").delete().eq("user_id", p.id);
    const b = await db
      .from("bookings")
      .insert({ user_id: p.id, airline: "BUS", status: "active" })
      .select("id")
      .single();
    const f = await db.from("flights").insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "BUS",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-05-03T02:00:00Z",
    });
    expect(f.error).toBeNull();
    await ciclo("2027-03-02T12:00:00Z");
    expect(buscas()).toEqual([]);
  });

  it("outro aeroporto (Galeão): nunca", async () => {
    await pessoa({ origin: "GIG", destination: "GRU" });
    await ciclo();
    expect(buscas()).toEqual([]);
  });

  it("depois de 4 semanas o teste acaba, e o resumo de domingo mostra o placar", async () => {
    const p = await pessoa();
    await ciclo();
    const { data: m } = await admin()
      .from("price_monitors")
      .select("id")
      .eq("user_id", p.id)
      .single();
    const { placarDoDomingo } = await import("@/lib/mentira/repo");
    const { rotinaDe } = await import("@/lib/semanas/semanas");
    const { PONTE_AEREA } = await import("@/lib/prices/rule");
    const b = await admin()
      .from("bookings")
      .insert({ user_id: p.id, airline: "G3", status: "active", amount_cents: 60000 })
      .select("id")
      .single();
    // Ida e volta por R$ 600: R$ 300 cada trecho.
    for (const [origin, destination, departs_at] of [
      ["SDU", "CGH", "2027-05-03T10:00:00Z"],
      ["CGH", "SDU", "2027-05-06T22:00:00Z"],
    ]) {
      const f = await admin().from("flights").insert({
        booking_id: b.data!.id,
        user_id: p.id,
        airline: "G3",
        origin,
        destination,
        departs_at,
      });
      expect(f.error).toBeNull();
    }
    const placar = await placarDoDomingo(admin(), p.id, {
      rotina: rotinaDe([{ id: "ida", active: true, ...PONTE_AEREA.rioSp }], "Rio de Janeiro"),
      domingo: "2027-03-07",
      timeZone: "America/Sao_Paulo",
    });
    expect(placar?.at(-1)?.replaceAll("\u00a0", " ")).toBe(
      "No que você também comprou: app R$ 240, você R$ 300.",
    );

    await admin().from("app_config").delete().eq("key", "mentira_last_run");
    rede.chamadas = [];
    const { error } = await admin().from("price_observations").insert({
      monitor_id: m!.id,
      user_id: p.id,
      flight_date: "2027-05-10",
      departs_local: "2027-05-10T07:10",
      airline: "G3",
      price_cents: 24000,
      provider: "travelpayouts",
      observed_at: "2027-03-29T11:00:00Z",
    });
    expect(error).toBeNull();
    await ciclo("2027-03-29T12:00:00Z");
    expect(buscas()).toEqual([]);
  });
});
