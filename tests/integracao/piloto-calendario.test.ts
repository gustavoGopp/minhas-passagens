// Fluxo do piloto do calendário (Google Flights pela SerpApi falsa): uma vez por dia,
// o agendador pede o menor preço de cada dia entre 60 e 150 dias à frente, numa busca,
// e guarda só contagens em price_calendar_pilot. Nada disso vira preço visto nem aviso.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return {
    getCurrentUser: async () => usuarioDaSessao(),
    getOptionalUser: async () => usuarioDaSessao(),
  };
});
const { enviarPush } = vi.hoisted(() => ({ enviarPush: vi.fn(async () => ({ statusCode: 201 })) }));
vi.mock("web-push", () => ({ default: { sendNotification: enviarPush } }));

const { runTick } = await import("@/lib/jobs/tick");
const { saveIntegration } = await import("@/lib/integrations/repo");
const { rodarPilotoDoCalendario } = await import("@/lib/prices/calendario-piloto");

// Segunda-feira, meio-dia em São Paulo. O monitor olha as segundas, das 6h às 10h.
const DIA_1 = "2027-03-01T15:00:00Z";
const noDia = (n: number) => new Date(Date.parse(DIA_1) + (n - 1) * 86_400_000).toISOString();

/** O que a SerpApi falsa devolve na busca de calendário, e o saldo da conta. */
const serp = {
  saldo: 100 as number | null,
  calendario: (inicio: string, fim: string): unknown => calendarioCheio(inicio, fim, 300),
};

/** Todos os dias do intervalo, ao mesmo preço (em reais). */
function calendarioCheio(inicio: string, fim: string, preco: number) {
  const prices = [];
  for (let d = inicio; d <= fim; d = addDays(d, 1)) prices.push({ outbound_date: d, price: preco });
  return {
    search_metadata: { status: "Success" },
    search_parameters: { engine: "google_flights_calendar", currency: "BRL" },
    prices,
  };
}

function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json")
    return serp.saldo === null
      ? json({ error: "fora do ar" }, 500)
      : json({ total_searches_left: serp.saldo });
  if (url.pathname !== "/search.json") return json({ error: "rota" }, 404);
  if (serp.saldo !== null) serp.saldo--;
  if (url.searchParams.get("engine") === "google_flights_calendar")
    return json(
      serp.calendario(
        url.searchParams.get("date_range_start") ?? "",
        url.searchParams.get("date_range_end") ?? "",
      ),
    );
  // Busca por data do piloto dos 14 dias: sem voos.
  return json({ best_flights: [], other_flights: [] });
}

/** Travelpayouts falso: um voo das 7h a R$ 240 em qualquer data pedida. */
function travelpayoutsFalso(url: URL) {
  const data = url.searchParams.get("departure_at");
  return json({
    success: true,
    currency: "brl",
    data: [
      {
        origin: "SDU",
        destination: "CGH",
        price: 240,
        airline: "G3",
        flight_number: "1000",
        departure_at: `${data}T07:00:00-03:00`,
        transfers: 0,
        duration_to: 65,
      },
    ],
  });
}

let bia: PessoaTeste;
let monitorId = "";

async function novoMonitor(nome: string, ativo: boolean) {
  const m = await admin()
    .from("price_monitors")
    .insert({
      user_id: bia.id,
      name: nome,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "10:00" }] },
      horizon_weeks: 22,
      target_cents: 10000,
      provider: "travelpayouts",
      frequency: "daily",
      active: ativo,
      next_check_at: ativo ? DIA_1 : null,
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  return m.data!.id as string;
}

beforeAll(async () => {
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": travelpayoutsFalso,
    "serpapi.com": serpapiFalsa,
  });
  bia = await novaPessoa("calendario-bia");
  entrarComo(bia);
  await saveIntegration(bia.id, "travelpayouts", "token-tp-ficticio", true);
  await saveIntegration(bia.id, "serpapi", "chave-serpapi-ficticia", true);
  monitorId = await novoMonitor("Rio → SP", true);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  if (bia) await admin().auth.admin.deleteUser(bia.id);
});

/** Roda o agendador no dia `n`, com o monitor vencido. */
async function ciclo(n: number, minutos = 0) {
  const agora = new Date(Date.parse(noDia(n)) + minutos * 60_000).toISOString();
  rede.chamadas = [];
  expect(
    (await admin().from("price_monitors").update({ next_check_at: agora }).eq("id", monitorId))
      .error,
  ).toBeNull();
  await runTick({ now: agora, recordTick: false });
}

const buscas = (engine: string) =>
  rede
    .para("serpapi.com")
    .map((c) => new URL(c.url))
    .filter((u) => u.pathname === "/search.json" && u.searchParams.get("engine") === engine);

async function rodada(dia: string) {
  const { data, error } = await admin()
    .from("price_calendar_pilot")
    .select("*")
    .eq("monitor_id", monitorId)
    .eq("round_date", dia)
    .order("range_start");
  expect(error).toBeNull();
  return (data ?? []) as Record<string, unknown>[];
}

describe("piloto do calendário", () => {
  it("dia 1: uma busca, de hoje+60 a hoje+150, antes das buscas por data; guarda só contagens", async () => {
    await ciclo(1);
    const cal = buscas("google_flights_calendar");
    expect(cal).toHaveLength(1);
    expect(Object.fromEntries(cal[0].searchParams)).toMatchObject({
      departure_id: "SDU",
      arrival_id: "CGH",
      date_range_start: "2027-04-30",
      date_range_end: "2027-07-29",
      type: "2",
      stops: "1",
      currency: "BRL",
      outbound_times: "6,9",
    });
    // O calendário tem prioridade na cota: sai antes da primeira busca por data.
    const ordem = rede
      .para("serpapi.com")
      .map((c) => new URL(c.url))
      .filter((u) => u.pathname === "/search.json")
      .map((u) => u.searchParams.get("engine"));
    expect(ordem[0]).toBe("google_flights_calendar");

    const linhas = await rodada("2027-03-01");
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      user_id: bia.id,
      range_start: "2027-04-30",
      range_end: "2027-07-29",
      requests: 1,
      searches_left_before: 100,
      searches_left_after: 99,
      time_filter: "6,9",
      dates_returned: 91,
      dates_priced: 91,
      dates_refused: 0,
      first_date: "2027-04-30",
      last_date: "2027-07-29",
      // 13 segundas entre 30/04 e 29/07.
      interest_dates: 13,
      interest_priced: 13,
      // Ainda não há preço do Travelpayouts gravado para comparar.
      interest_tp: 0,
      median_diff_cents: null,
      error: null,
      // Nomes dos campos da resposta, para saber depois se veio link do Google Flights.
      fields: "prices, search_metadata, search_parameters",
    });
  });

  it("o preço do calendário não vira preço visto nem aviso", async () => {
    const db = admin();
    const obs = await db.from("price_observations").select("provider").eq("user_id", bia.id);
    expect(new Set((obs.data ?? []).map((o) => o.provider))).toEqual(new Set(["travelpayouts"]));
    const avisos = await db.from("price_alerts").select("id").eq("user_id", bia.id);
    expect(avisos.data).toEqual([]);
  });

  it("no mesmo dia, outra checagem do monitor não busca o calendário de novo", async () => {
    await ciclo(1, 180);
    expect(buscas("google_flights_calendar")).toHaveLength(0);
    expect(await rodada("2027-03-01")).toHaveLength(1);
  });

  it("dia 2: compara com o Travelpayouts da véspera nas segundas (calendário R$ 300 × R$ 240)", async () => {
    await ciclo(2);
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    const [linha] = await rodada("2027-03-02");
    expect(linha).toMatchObject({
      range_start: "2027-05-01",
      range_end: "2027-07-30",
      interest_dates: 13,
      interest_priced: 13,
      interest_tp: 13,
      cheaper: 0,
      equal_price: 0,
      pricier: 13,
      median_diff_cents: 6000,
    });
  });

  it("dia 3: resposta fora do formato não vira preço; ficam só os nomes dos campos", async () => {
    serp.calendario = (inicio) => ({
      search_metadata: { status: "Success" },
      search_parameters: { currency: "BRL" },
      calendar: [{ date: inicio, value: 300 }],
    });
    await ciclo(3);
    const [linha] = await rodada("2027-03-03");
    expect(linha).toMatchObject({
      requests: 1,
      dates_returned: 0,
      dates_priced: 0,
      interest_priced: 0,
      error: "formato inesperado",
      fields: "calendar, search_metadata, search_parameters",
    });
  });

  it("dia 4: depois de uma rodada com erro, o intervalo é dividido em duas buscas", async () => {
    serp.calendario = (inicio, fim) => calendarioCheio(inicio, fim, 300);
    await ciclo(4);
    const cal = buscas("google_flights_calendar");
    expect(
      cal.map((u) => [
        u.searchParams.get("date_range_start"),
        u.searchParams.get("date_range_end"),
      ]),
    ).toEqual([
      ["2027-05-03", "2027-06-17"],
      ["2027-06-18", "2027-08-01"],
    ]);
    const linhas = await rodada("2027-03-04");
    expect(linhas.map((l) => [l.requests, l.dates_priced, l.error])).toEqual([
      [1, 46, null],
      [1, 45, null],
    ]);
  });

  it("dia 5: sem saber o saldo da SerpApi, não busca (e anota o motivo)", async () => {
    const guardado = serp.saldo;
    serp.saldo = null;
    await ciclo(5);
    serp.saldo = guardado;
    expect(buscas("google_flights_calendar")).toHaveLength(0);
    expect(await rodada("2027-03-05")).toMatchObject([
      { requests: 0, error: "saldo desconhecido" },
    ]);
  });

  it("dia 6: com 8 buscas de calendário já feitas no dia pela pessoa, não busca mais", async () => {
    const outro = await novoMonitor("SP → Rio", false);
    const ins = await admin()
      .from("price_calendar_pilot")
      .insert({
        user_id: bia.id,
        monitor_id: outro,
        round_date: "2027-03-06",
        checked_at: noDia(6),
        range_start: "2027-05-05",
        range_end: "2027-08-03",
        requests: 8,
      });
    expect(ins.error).toBeNull();
    await ciclo(6);
    expect(buscas("google_flights_calendar")).toHaveLength(0);
    expect(await rodada("2027-03-06")).toMatchObject([{ requests: 0, error: "teto do dia" }]);
  });

  it("dia 7: as buscas do calendário contam no teto do mês (240), junto com as buscas por data", async () => {
    // Até aqui, no mês: 5 buscas de calendário de verdade + 8 plantadas. Sobram 2 de 240.
    const ins = await admin()
      .from("price_checks")
      .insert({
        monitor_id: monitorId,
        user_id: bia.id,
        provider: "travelpayouts",
        checked_at: noDia(6),
        near_provider: "serpapi",
        near_requests: 238 - 13 - (await buscasPorDataNoMes()),
      });
    expect(ins.error).toBeNull();
    // A última rodada com busca (dia 4) foi em dois pedaços: esta usa as 2 que sobram.
    await ciclo(7);
    expect(buscas("google_flights_calendar")).toHaveLength(2);
    // Com o teto do mês alcançado pelo calendário, o piloto dos 14 dias não busca.
    expect(buscas("google_flights")).toHaveLength(0);
    const checks = await admin()
      .from("price_checks")
      .select("near_skipped")
      .eq("monitor_id", monitorId)
      .eq("checked_at", noDia(7));
    expect(checks.data).toEqual([{ near_skipped: "cota do mês" }]);
  });

  it("dia 8: com o teto do mês alcançado, o calendário também não busca", async () => {
    await ciclo(8);
    expect(buscas("google_flights_calendar")).toHaveLength(0);
    expect(await rodada("2027-03-08")).toMatchObject([{ requests: 0, error: "cota do mês" }]);
  });

  it("a contagem de buscas do mês mostrada à pessoa inclui as do calendário", async () => {
    const { pilotComparison } = await import("@/lib/prices/repo");
    // 15 de calendário (7 de verdade + 8 plantadas) + 225 por data = o teto de 240.
    expect((await pilotComparison(bia.id, noDia(8))).serpUsedThisMonth).toBe(240);
  });

  it("a pessoa lê as próprias linhas do piloto e não consegue alterá-las", async () => {
    const minhas = await bia.cliente.from("price_calendar_pilot").select("id");
    expect(minhas.error).toBeNull();
    expect((minhas.data ?? []).length).toBeGreaterThan(0);
    const grava = await bia.cliente
      .from("price_calendar_pilot")
      .update({ requests: 0 })
      .eq("user_id", bia.id)
      .select("id");
    expect(grava.data ?? []).toEqual([]);
  });
});

// Revisão em sessão limpa: o que faltava provar. Abril é mês novo: a cota recomeça.
describe("piloto do calendário: falhas e corridas", () => {
  /** Falha plantada nas chamadas ao banco para a tabela do piloto, por método HTTP. */
  const banco = { falhar: null as "GET" | "POST" | null };

  beforeAll(() => {
    const redeFalsa = globalThis.fetch;
    vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada instanceof Request ? entrada.url : entrada);
      if (
        banco.falhar &&
        url.includes("/rest/v1/price_calendar_pilot") &&
        (init?.method ?? "GET") === banco.falhar
      )
        return json({ message: "falha plantada pelo teste" }, 500);
      return redeFalsa(entrada, init);
    });
  });

  async function monitorDoTeste() {
    const { data, error } = await admin()
      .from("price_monitors")
      .select("*")
      .eq("id", monitorId)
      .single();
    expect(error).toBeNull();
    return data as Parameters<typeof rodarPilotoDoCalendario>[1];
  }

  async function checagem(n: number) {
    const { data, error } = await admin()
      .from("price_checks")
      .select("error, dates_with_data, near_skipped, near_requests")
      .eq("monitor_id", monitorId)
      .eq("checked_at", noDia(n));
    expect(error).toBeNull();
    return data ?? [];
  }

  it("duas checagens do mesmo monitor ao mesmo tempo: a rodada do dia acontece uma vez só", async () => {
    rede.chamadas = [];
    const m = await monitorDoTeste();
    const chave = "chave-serpapi-ficticia";
    await Promise.all([
      rodarPilotoDoCalendario(admin(), m, chave, noDia(40), 0),
      rodarPilotoDoCalendario(admin(), m, chave, noDia(40), 0),
    ]);
    // A última rodada com busca foi em dois pedaços: 2 buscas, e não 4.
    expect(buscas("google_flights_calendar")).toHaveLength(2);
    expect((await rodada("2027-04-09")).map((l) => l.requests)).toEqual([1, 1]);
  });

  it("o piloto não consegue gravar: a checagem normal roda, as buscas por data continuam e a falha fica registrada", async () => {
    banco.falhar = "POST";
    await ciclo(41);
    banco.falhar = null;
    expect(buscas("google_flights_calendar")).toHaveLength(0);
    const [c] = await checagem(41);
    expect(c).toMatchObject({ error: null, near_skipped: null });
    expect(Number(c.dates_with_data)).toBeGreaterThan(0);
    expect(buscas("google_flights").length).toBeGreaterThan(0);
    const falhas = await admin()
      .from("registro_falhas")
      .select("origem")
      .eq("origem", "precos:piloto-do-calendario");
    expect((falhas.data ?? []).length).toBeGreaterThan(0);
  });

  it("o piloto não consegue nem contar a cota: a checagem normal roda, sem nenhuma busca na SerpApi", async () => {
    banco.falhar = "GET";
    await ciclo(42);
    banco.falhar = null;
    const [c] = await checagem(42);
    expect(c).toMatchObject({ error: null, near_skipped: "não deu para contar a cota" });
    expect(Number(c.dates_with_data)).toBeGreaterThan(0);
    expect(rede.para("serpapi.com").filter((x) => x.url.includes("/search.json"))).toEqual([]);
  });

  it("a busca que não responde fica contada, com o motivo", async () => {
    serp.calendario = () => {
      throw new Error("conexão cortada");
    };
    await ciclo(43);
    serp.calendario = (inicio, fim) => calendarioCheio(inicio, fim, 300);
    const linhas = await rodada("2027-04-12");
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) expect(l).toMatchObject({ requests: 1, error: "sem resposta" });
    expect((await checagem(43))[0]).toMatchObject({ error: null });
  });

  it("com a SerpApi lenta, o segundo pedaço fica para outro dia (o piloto não segura a checagem)", async () => {
    rede.chamadas = [];
    const m = await monitorDoTeste();
    // Relógio falso: cada leitura da hora anda 7 segundos.
    let t = Date.parse(noDia(44));
    const relogio = () => (t += 7000);
    await rodarPilotoDoCalendario(
      admin(),
      m,
      "chave-serpapi-ficticia",
      noDia(44),
      0,
      fetch,
      relogio,
    );
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    expect(await rodada("2027-04-13")).toHaveLength(1);
  });
});

async function buscasPorDataNoMes() {
  const { data, error } = await admin()
    .from("price_checks")
    .select("near_requests")
    .eq("user_id", bia.id)
    .eq("near_provider", "serpapi");
  expect(error).toBeNull();
  return (data ?? []).reduce((n, r) => n + Number(r.near_requests ?? 0), 0);
}
