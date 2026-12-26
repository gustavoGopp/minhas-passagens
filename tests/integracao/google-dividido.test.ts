// Tabelas 1 e 2, aprovadas pelo dono em 23/12/2026 (issues 119 e 129), com a SerpApi falsa:
// dois monitores que querem o mesmo voo gastam uma busca e geram um aviso; e o limite do
// mês aparece em Preços e gera um aviso só. As contas puras estão em src/lib/prices.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/holidays/dates";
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
const { situacaoDoGoogle } = await import("@/lib/prices/google-situacao");

// Segunda-feira, meio-dia em São Paulo.
const AGORA = "2027-03-01T15:00:00Z";
const SEGUNDA = "2027-05-03";

/** O que as fontes falsas devolvem, em reais. */
const fonte = { google: 240, saldo: 100, statusDaConta: 200, statusDaBusca: 200, tp: 200 };

function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json")
    return json({ total_searches_left: fonte.saldo }, fonte.statusDaConta);
  if (url.searchParams.get("engine") === "google_flights_calendar") {
    const prices = [];
    const fim = url.searchParams.get("date_range_end") ?? "";
    for (let d = url.searchParams.get("date_range_start") ?? ""; d <= fim; d = addDays(d, 1))
      prices.push({ outbound_date: d, price: 300 });
    return json({ search_parameters: { currency: "BRL" }, prices });
  }
  const data = url.searchParams.get("outbound_date") ?? "";
  if (fonte.statusDaBusca !== 200) return json({ error: "fora do ar" }, fonte.statusDaBusca);
  return json({
    best_flights: [
      {
        flights: [
          {
            departure_airport: { id: "SDU", time: `${data} 07:10` },
            arrival_airport: { id: "CGH", time: `${data} 08:15` },
            flight_number: "G3 1001",
          },
        ],
        total_duration: 65,
        price: fonte.google,
      },
    ],
  });
}

const pessoas: PessoaTeste[] = [];
let chat = 9100;

beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": () => json({ success: true, currency: "brl", data: [] }, fonte.tp),
    "serpapi.com": serpapiFalsa,
  }),
);
beforeEach(() => {
  Object.assign(fonte, {
    google: 240,
    saldo: 100,
    statusDaConta: 200,
    statusDaBusca: 200,
    tp: 200,
  });
  rede.chamadas = [];
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

/** Pessoa com as duas chaves e um chat do Telegram, para contar os avisos que saem. */
async function pessoa() {
  const p = await novaPessoa("google-dividido");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "travelpayouts", "token-tp-ficticio", true);
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  const db = admin();
  const meuChat = chat++;
  for (const r of [
    await db.from("profiles").update({ notify_telegram: true }).eq("id", p.id),
    await db.from("telegram_links").insert({ user_id: p.id, chat_id: meuChat, linked_at: AGORA }),
  ])
    expect(r.error).toBeNull();
  const avisos = () =>
    rede
      .para("api.telegram.org")
      .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
      .filter((c) => c.chat_id === meuChat)
      .map((c) => c.text);
  return { id: p.id, avisos };
}

/** Monitor SDU→CGH da segunda 03/05, das 6h às 10h, com margem de R$ 20. */
async function monitor(
  userId: string,
  kind: "weekly" | "dates",
  target_cents: number,
  over: Record<string, unknown> = {},
) {
  const janela = { from: "06:00", to: "10:00" };
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: userId,
      name: kind,
      kind,
      origin: "SDU",
      destination: "CGH",
      rule:
        kind === "weekly"
          ? { kind, slots: [{ weekday: 1, ...janela }] }
          : { kind, ranges: [{ start: SEGUNDA, end: SEGUNDA, ...janela }] },
      horizon_weeks: 3,
      target_cents,
      margin_cents: 2000,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: AGORA,
      ...over,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

const minutos = (n: number) => new Date(Date.parse(AGORA) + n * 60_000).toISOString();
async function ciclo(n = 0) {
  await runTick({ now: minutos(n), recordTick: false });
}

const buscasDaSegunda = () =>
  rede
    .para("serpapi.com")
    .map((c) => new URL(c.url).searchParams)
    .filter((q) => q.get("engine") === "google_flights" && q.get("outbound_date") === SEGUNDA);

async function precosDoGoogle(monitorId: string) {
  const { data, error } = await admin()
    .from("price_observations")
    .select("flight_date, price_cents, check_id")
    .eq("monitor_id", monitorId)
    .eq("provider", "serpapi")
    .eq("flight_date", SEGUNDA);
  expect(error).toBeNull();
  return data ?? [];
}
async function alertas(monitorId: string) {
  const { data, error } = await admin()
    .from("price_alerts")
    .select("id")
    .eq("monitor_id", monitorId)
    .eq("flight_date", SEGUNDA);
  expect(error).toBeNull();
  return (data ?? []).length;
}
async function falhas(origem: string) {
  const { data, error } = await admin()
    .from("registro_falhas")
    .select("mensagem")
    .eq("origem", origem);
  expect(error).toBeNull();
  return (data ?? []).map((f) => String(f.mensagem));
}

describe("tabela 2: dois monitores no mesmo voo", () => {
  it("linhas 1 e 2: uma busca, o preço vale para os dois e sai um aviso só", async () => {
    const p = await pessoa();
    const semanal = await monitor(p.id, "weekly", 25000);
    const datas = await monitor(p.id, "dates", 25000);
    await ciclo();
    expect(buscasDaSegunda()).toHaveLength(1);
    // Cada monitor tem o preço uma vez, dentro da própria checagem (é o que a tela mostra).
    for (const id of [semanal, datas])
      expect(await precosDoGoogle(id)).toEqual([
        { flight_date: SEGUNDA, price_cents: 24000, check_id: expect.any(String) },
      ]);
    expect((await alertas(semanal)) + (await alertas(datas))).toBe(1);
    await ciclo(5);
    const daSegunda = p.avisos().filter((t) => t.includes("03/05"));
    expect(daSegunda).toHaveLength(1);
    expect(daSegunda[0]).toContain("240,00");
  });

  it("linha 3: voo a R$ 280, alvos de R$ 250 e R$ 300 com margem de R$ 20: um aviso, do de R$ 300, mesmo que ele não seja checado hoje", async () => {
    fonte.google = 280;
    const p = await pessoa();
    const baixo = await monitor(p.id, "weekly", 25000);
    // Este só é checado na segunda que vem: o aviso não pode esperar.
    const alto = await monitor(p.id, "dates", 30000, {
      frequency: "weekly",
      next_check_at: "2027-03-08T10:00:00Z",
    });
    await ciclo();
    expect(buscasDaSegunda()).toHaveLength(1);
    expect([await alertas(baixo), await alertas(alto)]).toEqual([0, 1]);
  });

  it("linha 3 com histórico: o de R$ 250 só teria 'menor já visto'; sai o aviso do alvo, um só", async () => {
    fonte.google = 280;
    const p = await pessoa();
    const baixo = await monitor(p.id, "weekly", 25000);
    const alto = await monitor(p.id, "dates", 30000);
    const antes = Array.from({ length: 12 }, (_, i) => ({
      monitor_id: baixo,
      user_id: p.id,
      flight_date: "2027-05-10",
      departs_local: "2027-05-10T07:10",
      airline: "G3",
      price_cents: 33000,
      provider: "serpapi",
      observed_at: minutos(-1440 * (i + 1)),
    }));
    expect((await admin().from("price_observations").insert(antes)).error).toBeNull();
    await ciclo();
    expect([await alertas(baixo), await alertas(alto)]).toEqual([0, 1]);
    await ciclo(5);
    expect(p.avisos().filter((t) => t.includes("03/05"))).toHaveLength(1);
  });

  it("linha 3 com voo a R$ 260: perto do alvo de um e no alvo do outro; sai só o do alvo", async () => {
    fonte.google = 260;
    const p = await pessoa();
    const baixo = await monitor(p.id, "weekly", 25000);
    const alto = await monitor(p.id, "dates", 30000);
    await ciclo();
    expect([await alertas(baixo), await alertas(alto)]).toEqual([0, 1]);
    await ciclo(5);
    expect(p.avisos().filter((t) => t.includes("03/05"))).toHaveLength(1);
  });

  it("linha 4: um aceita conexão e o outro só voo direto: duas buscas", async () => {
    const p = await pessoa();
    await monitor(p.id, "weekly", 25000);
    await monitor(p.id, "dates", 25000, { allow_connections: true });
    await ciclo();
    expect(
      buscasDaSegunda()
        .map((q) => q.get("stops"))
        .sort(),
    ).toEqual(["1", null]);
  });
});

describe("tabela 1: limite do Google", () => {
  it("linhas 2 e 3: as 240 acabaram: Preços mostra e sai um aviso só; no mês seguinte some", async () => {
    const p = await pessoa();
    const id = await monitor(p.id, "weekly", 25000);
    const usadas = await admin().from("price_checks").insert({
      monitor_id: id,
      user_id: p.id,
      provider: "travelpayouts",
      checked_at: AGORA,
      near_provider: "serpapi",
      near_requests: 240,
    });
    expect(usadas.error).toBeNull();
    await ciclo();
    await ciclo(5);
    await ciclo(10);
    const doLimite = p.avisos().filter((t) => t.includes("Google Flights parado"));
    expect(doLimite).toHaveLength(1);
    expect(doLimite[0]).toContain("até 01/04");
    // A tela lê com o acesso da própria pessoa.
    const cliente = pessoas.at(-1)!.cliente;
    expect(await situacaoDoGoogle(cliente, p.id, minutos(10))).toEqual({
      tipo: "cota",
      volta: "01/04",
    });
    expect(await situacaoDoGoogle(cliente, p.id, "2027-04-01T00:05:00Z")).toBeNull();
  });

  it("linha 4: a SerpApi recusou a chave: Preços diz isso, sem aviso", async () => {
    fonte.statusDaConta = 401;
    const p = await pessoa();
    await monitor(p.id, "weekly", 25000);
    await ciclo();
    await ciclo(5);
    expect(buscasDaSegunda()).toEqual([]);
    expect(await situacaoDoGoogle(pessoas.at(-1)!.cliente, p.id, minutos(5))).toEqual({
      tipo: "chave",
    });
    expect(p.avisos().filter((t) => t.includes("Google"))).toEqual([]);
  });

  it("linha 5: uma busca falhou: nada na tela, e a falha vai para o registro sem dizer a rota", async () => {
    fonte.statusDaBusca = 500;
    const p = await pessoa();
    await monitor(p.id, "dates", 25000);
    await ciclo();
    expect(await situacaoDoGoogle(pessoas.at(-1)!.cliente, p.id, minutos(1))).toBeNull();
    expect(await falhas("precos:google")).toContain("1 de 1 buscas por data falharam");
  });

  it("a fonte grátis falhou em tudo e o Google respondeu: a checagem vale, e a falha vai para o registro (issue 131)", async () => {
    fonte.tp = 500;
    const p = await pessoa();
    const id = await monitor(p.id, "weekly", 25000);
    await ciclo();
    const m = await admin().from("price_monitors").select("last_error").eq("id", id).single();
    expect(m.data).toEqual({ last_error: null });
    expect(await falhas("precos:fonte")).toContain("3 de 3 consultas falharam");
  });
});
