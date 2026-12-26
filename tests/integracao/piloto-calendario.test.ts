// Busca do Google de 2 a 5 meses à frente (regra aprovada pelo dono em 04/12), com a
// SerpApi falsa: uma vez por dia e por rota, o calendário diz o menor preço de cada dia
// entre 60 e 150 dias à frente; as datas-alvo mais baratas ganham busca por data, e nelas
// o preço, o aviso e o link passam a ser os do Google. Cada "linha N" é uma linha da
// tabela aprovada; as contas puras estão em src/lib/prices/calendario.test.ts.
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
const { rodarGoogleDoDia } = await import("@/lib/prices/calendario-piloto");

// Segunda-feira, meio-dia em São Paulo.
const DIA_1 = "2027-03-01T15:00:00Z";
const noDia = (n: number) => new Date(Date.parse(DIA_1) + (n - 1) * 86_400_000).toISOString();
const dataDoDia = (n: number) => addDays("2027-03-01", n - 1);
const LINK = (data: string) => `https://www.google.com/travel/flights/search?tfs=ficticio-${data}`;
const SEM_RESULTADO = "Google Flights Calendar hasn't returned any results for this query.";

/** O que a SerpApi falsa devolve: saldo da conta, calendário por rota e busca por data. */
const serp = {
  saldo: 100 as number | null,
  /** Preço do calendário (em reais) por data; o resto do intervalo sai a R$ 300. */
  precos: new Map<string, number>([
    ["2027-05-03", 250],
    ["2027-05-10", 240],
    ["2027-05-17", 260],
    ["2027-05-24", 270],
    ["2027-05-31", 280],
    ["2027-05-09", 200],
    ["2027-05-16", 210],
  ]),
  /** Resposta do calendário de CGH→SDU: como em produção em 04/12, sem resultado. */
  calendario: (url: URL): unknown =>
    url.searchParams.get("departure_id") === "CGH"
      ? { search_metadata: { status: "Success" }, error: SEM_RESULTADO }
      : calendarioCheio(
          url.searchParams.get("date_range_start") ?? "",
          url.searchParams.get("date_range_end") ?? "",
        ),
  /** Todas as buscas por data feitas (data do voo), para provar a linha 7. */
  porData: [] as string[],
};

function calendarioCheio(inicio: string, fim: string) {
  const prices = [];
  for (let d = inicio; d <= fim; d = addDays(d, 1))
    prices.push({ outbound_date: d, price: serp.precos.get(d) ?? 300 });
  return {
    search_metadata: { status: "Success", google_flights_calendar_url: "https://example.com" },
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
    return json(serp.calendario(url));
  // Busca por data: um voo às 7h10 e outro às 19h10, a R$ 255, com o link daquela busca.
  const data = url.searchParams.get("outbound_date") ?? "";
  const origem = url.searchParams.get("departure_id") ?? "";
  const destino = url.searchParams.get("arrival_id") ?? "";
  serp.porData.push(data);
  const voo = (hora: string, numero: string) => ({
    flights: [
      {
        departure_airport: { id: origem, time: `${data} ${hora}` },
        arrival_airport: { id: destino, time: `${data} ${hora}` },
        flight_number: numero,
      },
    ],
    total_duration: 65,
    price: 255,
  });
  return json({
    best_flights: [voo("07:10", "G3 1001")],
    other_flights: [voo("19:10", "G3 1002")],
    search_metadata: { google_flights_url: LINK(data) },
    price_insights: {
      lowest_price: 255,
      price_level: "low",
      typical_price_range: [280, 420],
      price_history: [[Date.parse("2027-02-27T03:00:00Z") / 1000, 310]],
    },
  });
}

/** Travelpayouts falso: voos das 7h e das 19h a R$ 300 em qualquer data pedida. */
function travelpayoutsFalso(url: URL) {
  const data = url.searchParams.get("departure_at");
  const voo = (hora: string) => ({
    origin: url.searchParams.get("origin"),
    destination: url.searchParams.get("destination"),
    price: 300,
    airline: "G3",
    flight_number: "1000",
    departure_at: `${data}T${hora}:00-03:00`,
    transfers: 0,
    duration_to: 65,
  });
  return json({ success: true, currency: "brl", data: [voo("07:00"), voo("19:00")] });
}

let bia: PessoaTeste;
/** Monitores: A (Rio→SP, segundas de manhã), B (Rio→SP, domingos) e C (SP→Rio, quintas). */
const monitores: Record<string, string> = {};

async function novoMonitor(
  nome: string,
  rota: [string, string],
  slot: { weekday: number; from: string; to: string },
) {
  const m = await admin()
    .from("price_monitors")
    .insert({
      user_id: bia.id,
      name: nome,
      kind: "weekly",
      origin: rota[0],
      destination: rota[1],
      rule: { kind: "weekly", slots: [slot] },
      // Horizonte curto: as datas de 2 a 5 meses entram mesmo além dele.
      horizon_weeks: 3,
      // Alvo de R$ 260: o Travelpayouts (R$ 300) não avisa; o Google (R$ 255) avisa.
      target_cents: 26000,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: DIA_1,
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  monitores[nome] = m.data!.id as string;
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
  await novoMonitor("A", ["SDU", "CGH"], { weekday: 1, from: "06:00", to: "10:00" });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  if (bia) await admin().auth.admin.deleteUser(bia.id);
});

/** Roda o agendador no dia `n`, com todos os monitores vencidos. */
async function ciclo(n: number, minutos = 0) {
  const agora = new Date(Date.parse(noDia(n)) + minutos * 60_000).toISOString();
  rede.chamadas = [];
  expect(
    (await admin().from("price_monitors").update({ next_check_at: agora }).eq("user_id", bia.id))
      .error,
  ).toBeNull();
  await runTick({ now: agora, recordTick: false });
}

const buscas = (engine: string) =>
  rede
    .para("serpapi.com")
    .map((c) => new URL(c.url))
    .filter((u) => u.pathname === "/search.json" && u.searchParams.get("engine") === engine);

const nomeDe = (id: unknown) => Object.entries(monitores).find(([, v]) => v === id)?.[0] ?? "?";

async function linhasDoDia(n: number) {
  const { data, error } = await admin()
    .from("price_calendar_pilot")
    .select("*")
    .eq("user_id", bia.id)
    .eq("round_date", dataDoDia(n))
    .order("range_start");
  expect(error).toBeNull();
  return (data ?? []) as Record<string, unknown>[];
}
/** As linhas de calendário do dia (intervalo de vários dias). */
const calendarios = async (n: number) =>
  (await linhasDoDia(n)).filter((l) => l.range_start !== l.range_end);
/** As buscas por data do dia: [monitor, data do voo], em ordem. */
async function porData(n: number) {
  return (await linhasDoDia(n))
    .filter((l) => l.range_start === l.range_end)
    .map((l) => `${nomeDe(l.monitor_id)} ${String(l.range_start)}`)
    .sort();
}

async function checagens(n: number, minutos = 0) {
  const agora = new Date(Date.parse(noDia(n)) + minutos * 60_000).toISOString();
  const { data, error } = await admin()
    .from("price_checks")
    .select("monitor_id, error, dates_with_data, near_skipped, near_requests")
    .eq("user_id", bia.id)
    .eq("checked_at", agora);
  expect(error).toBeNull();
  return data ?? [];
}

describe("Google de 2 a 5 meses: calendário e buscas por data", () => {
  it("linhas 1, 2 e 4 (dia 1): uma busca de calendário de hoje+60 a hoje+150 e, depois, busca por data nas 4 segundas mais baratas", async () => {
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
    });
    // O calendário vai sem filtro de horário: é o menor preço do dia inteiro.
    expect(cal[0].searchParams.has("outbound_times")).toBe(false);
    // Linha 8: o calendário sai antes das buscas por data.
    const ordem = rede
      .para("serpapi.com")
      .map((c) => new URL(c.url))
      .filter((u) => u.pathname === "/search.json")
      .map((u) => u.searchParams.get("outbound_date") ?? "calendário");
    expect(ordem[0]).toBe("calendário");
    expect(ordem.slice(1).sort()).toEqual(["2027-05-03", "2027-05-10", "2027-05-17", "2027-05-24"]);
    for (const u of buscas("google_flights"))
      expect(Object.fromEntries(u.searchParams)).toMatchObject({
        departure_id: "SDU",
        arrival_id: "CGH",
        stops: "1",
      });

    expect(await calendarios(1)).toMatchObject([
      {
        monitor_id: monitores.A,
        range_start: "2027-04-30",
        range_end: "2027-07-29",
        requests: 1,
        searches_left_before: 100,
        searches_left_after: 99,
        time_filter: null,
        dates_returned: 91,
        dates_priced: 91,
        dates_refused: 0,
        first_date: "2027-04-30",
        last_date: "2027-07-29",
        // 13 segundas entre 01/05 e 29/07.
        interest_dates: 13,
        interest_priced: 13,
        error: null,
        fields:
          "prices, search_metadata, search_metadata.google_flights_calendar_url, search_parameters",
      },
    ]);
    // Cada busca por data fica gravada com o preço do calendário e a diferença para ele.
    const datas = (await linhasDoDia(1)).filter((l) => l.range_start === l.range_end);
    expect(
      datas.map((l) => [l.range_start, l.requests, l.fields, l.median_diff_cents, l.error]),
    ).toEqual([
      ["2027-05-03", 1, "busca por data; calendario_centavos=25000", 500, null],
      ["2027-05-10", 1, "busca por data; calendario_centavos=24000", 1500, null],
      ["2027-05-17", 1, "busca por data; calendario_centavos=26000", -500, null],
      ["2027-05-24", 1, "busca por data; calendario_centavos=27000", -1500, null],
    ]);
    for (const l of datas) expect(l).toMatchObject({ dates_returned: 1, dates_priced: 1 });
  });

  it("o que o Google mostrou fica guardado por trecho: os 91 preços e, nas 4 datas buscadas, os voos e a faixa típica", async () => {
    const { data, error } = await admin()
      .from("google_do_dia")
      .select("*")
      .eq("user_id", bia.id)
      .order("flight_date");
    expect(error).toBeNull();
    expect(data).toHaveLength(91);
    for (const l of data!)
      expect(l).toMatchObject({
        origin: "SDU",
        destination: "CGH",
        visto_em: "2027-03-01",
        so_direto: true,
      });
    const da = (dia: string) => data!.find((l) => l.flight_date === dia);
    expect(da("2027-05-09")).toMatchObject({ menor_cents: 20000, voos: null, nivel: null });
    // O preço do calendário não é apagado pela busca por data, e entram os dois voos, não só o
    // da janela do monitor.
    expect(da("2027-05-03")).toMatchObject({
      menor_cents: 25000,
      voos: [
        { hora: "07:10", cia: "G3", centavos: 25500, paradas: 0 },
        { hora: "19:10", cia: "G3", centavos: 25500, paradas: 0 },
      ],
      faixa_de_cents: 28000,
      faixa_ate_cents: 42000,
      nivel: "low",
      historico: [{ dia: "2027-02-27", centavos: 31000 }],
    });
    expect(data!.filter((l) => l.voos).map((l) => l.flight_date)).toEqual([
      "2027-05-03",
      "2027-05-10",
      "2027-05-17",
      "2027-05-24",
    ]);
  });

  it("linha 6: nas datas que ganharam busca por data, o preço visto, o aviso e o link são os do Google; nas outras, o Travelpayouts", async () => {
    const db = admin();
    const obs = await db
      .from("price_observations")
      .select("flight_date, provider, price_cents, departs_local, booking_url")
      .eq("user_id", bia.id)
      .order("flight_date");
    expect(obs.error).toBeNull();
    const doGoogle = (obs.data ?? []).filter((o) => o.provider === "serpapi");
    // Só o voo da manhã passa na janela do monitor (6h às 10h).
    expect(
      doGoogle.map((o) => [o.flight_date, Number(o.price_cents), o.departs_local, o.booking_url]),
    ).toEqual(
      ["2027-05-03", "2027-05-10", "2027-05-17", "2027-05-24"].map((d) => [
        d,
        25500,
        `${d}T07:10`,
        LINK(d),
      ]),
    );
    const doTp = (obs.data ?? []).filter((o) => o.provider === "travelpayouts");
    // As 3 segundas do horizonte de 3 semanas do monitor.
    expect(doTp.map((o) => [o.flight_date, Number(o.price_cents), o.booking_url])).toEqual(
      ["2027-03-08", "2027-03-15", "2027-03-22"].map((d) => [d, 30000, null]),
    );
    const avisos = await db
      .from("price_alerts")
      .select("flight_date, price_cents, booking_url")
      .eq("user_id", bia.id)
      .order("flight_date");
    expect(avisos.data).toEqual(
      ["2027-05-03", "2027-05-10", "2027-05-17", "2027-05-24"].map((d) => ({
        flight_date: d,
        price_cents: 25500,
        booking_url: LINK(d),
      })),
    );
  });

  it("linha 7: nenhuma busca da SerpApi em data a menos de 60 dias", async () => {
    // O monitor tem segundas nos próximos 14 dias (08/03 e 15/03): o piloto antigo as buscava.
    expect(serp.porData.length).toBe(4);
    expect(serp.porData.filter((d) => d < "2027-04-30")).toEqual([]);
  });

  it("linha 1: no mesmo dia, outra checagem não busca o calendário nem as datas de novo", async () => {
    await ciclo(1, 180);
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"))).toEqual([]);
    expect(await calendarios(1)).toHaveLength(1);
    expect((await checagens(1, 180))[0]).toMatchObject({ error: null, near_skipped: null });
  });

  it("linhas 1, 4 e 5 (dia 2): dois monitores da mesma rota dividem um calendário e as 4 buscas; data buscada ontem sem queda não volta", async () => {
    await novoMonitor("B", ["SDU", "CGH"], { weekday: 0, from: "12:00", to: "23:59" });
    await ciclo(2);
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    expect(await calendarios(2)).toMatchObject([{ monitor_id: monitores.A, requests: 1 }]);
    // Domingos 09/05 (R$ 200) e 16/05 (R$ 210), a segunda 31/05 (R$ 280) e, no empate a
    // R$ 300, a data mais próxima (domingo 02/05). As 4 segundas de ontem ficam de fora.
    expect(await porData(2)).toEqual([
      "A 2027-05-31",
      "B 2027-05-02",
      "B 2027-05-09",
      "B 2027-05-16",
    ]);
    expect(buscas("google_flights")).toHaveLength(4);
    // O monitor dos domingos recebe o voo da noite (janela de 12h a 23h59).
    const obs = await admin()
      .from("price_observations")
      .select("flight_date, departs_local")
      .eq("monitor_id", monitores.B)
      .eq("provider", "serpapi")
      .order("flight_date");
    expect(obs.data).toEqual(
      ["2027-05-02", "2027-05-09", "2027-05-16"].map((d) => ({
        flight_date: d,
        departs_local: `${d}T19:10`,
      })),
    );
  });

  it("linhas 3 e 5 (dia 3): data com queda de 10% no calendário volta; data em que a pessoa já tem voo não é candidata", async () => {
    // 10/05 cai de R$ 240 para R$ 200. E a pessoa compra um voo SDU→CGH para o domingo 30/05.
    serp.precos.set("2027-05-10", 200);
    const db = admin();
    const reserva = await db
      .from("bookings")
      .insert({ user_id: bia.id, airline: "G3", status: "active" })
      .select("id")
      .single();
    expect(reserva.error).toBeNull();
    const voo = await db.from("flights").insert({
      user_id: bia.id,
      booking_id: reserva.data!.id,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-05-30T18:00:00Z",
    });
    expect(voo.error).toBeNull();
    await ciclo(3);
    // Depois de 10/05, tudo a R$ 300: as mais próximas ainda não buscadas. O domingo
    // 30/05 seria a terceira, mas já tem voo: entram 06/06 e a segunda 07/06.
    expect(await porData(3)).toEqual([
      "A 2027-05-10",
      "A 2027-06-07",
      "B 2027-05-23",
      "B 2027-06-06",
    ]);
  });

  it("linha 9 (dia 4): rota sem calendário tenta uma vez sem o filtro de direto e entra em rodízio; as 4 buscas se dividem entre as rotas", async () => {
    await novoMonitor("C", ["CGH", "SDU"], { weekday: 4, from: "18:00", to: "23:59" });
    await ciclo(4);
    const cal = buscas("google_flights_calendar").filter(
      (u) => u.searchParams.get("departure_id") === "CGH",
    );
    expect(cal.map((u) => u.searchParams.get("stops"))).toEqual(["1", null]);
    const [linha] = (await calendarios(4)).filter((l) => l.monitor_id === monitores.C);
    expect(linha).toMatchObject({
      requests: 2,
      time_filter: "sem filtro de direto",
      dates_priced: 0,
      error: SEM_RESULTADO,
    });
    // Duas buscas por data para cada rota. Em CGH→SDU, as duas primeiras quintas da faixa.
    const datas = await porData(4);
    expect(datas.filter((d) => d.startsWith("C"))).toEqual(["C 2027-05-06", "C 2027-05-13"]);
    expect(datas.filter((d) => !d.startsWith("C"))).toHaveLength(2);
    expect(buscas("google_flights")).toHaveLength(4);
  });

  it("linha 9 (dia 5): o rodízio segue pelas datas há mais tempo sem busca; rota sem data-alvo na faixa não gasta calendário nem tira vaga das outras", async () => {
    // Monitor de uma data só, daqui a 10 dias, em outra rota: nada de 2 a 5 meses.
    const perto = await admin()
      .from("price_monitors")
      .insert({
        user_id: bia.id,
        name: "D",
        kind: "dates",
        origin: "SDU",
        destination: "BSB",
        rule: {
          kind: "dates",
          ranges: [{ start: "2027-03-15", end: "2027-03-15", from: "00:00", to: "23:59" }],
        },
        horizon_weeks: 3,
        target_cents: 26000,
        provider: "travelpayouts",
        frequency: "daily",
        active: true,
        next_check_at: DIA_1,
      })
      .select("id")
      .single();
    expect(perto.error).toBeNull();
    await ciclo(5);
    await admin().from("price_monitors").delete().eq("id", perto.data!.id);
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("BSB"))).toEqual([]);
    expect(await porData(5)).toHaveLength(4);
    expect((await porData(5)).filter((d) => d.startsWith("C"))).toEqual([
      "C 2027-05-20",
      "C 2027-05-27",
    ]);
    // A tentativa sem o filtro de direto falhou ontem: hoje a rota gasta só 1 de calendário.
    const cal = buscas("google_flights_calendar");
    expect(
      cal.map((u) => [u.searchParams.get("departure_id"), u.searchParams.get("stops")]),
    ).toEqual(
      expect.arrayContaining([
        ["SDU", "1"],
        ["CGH", "1"],
      ]),
    );
    expect(cal).toHaveLength(2);
  });

  it("linha 8 (dia 6): sem saber o saldo da SerpApi, não busca nada no Google; o Travelpayouts segue normal", async () => {
    const guardado = serp.saldo;
    serp.saldo = null;
    await ciclo(6);
    serp.saldo = guardado;
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"))).toEqual([]);
    expect((await calendarios(6)).map((l) => [l.requests, l.error])).toEqual([
      [0, "saldo desconhecido"],
      [0, "saldo desconhecido"],
    ]);
    const feitas = await checagens(6);
    expect(feitas).toHaveLength(3);
    for (const c of feitas) {
      expect(c.error).toBeNull();
      expect(Number(c.dates_with_data)).toBeGreaterThan(0);
    }
    expect(feitas.map((c) => c.near_skipped)).toContain("saldo desconhecido");
  });

  it("linha 8 (dia 7): com 2 buscas sobrando no teto de 240, sai o calendário e só 1 busca por data; fica anotado 'cota do mês'", async () => {
    const usadas = await buscasNoMes();
    const ins = await admin()
      .from("price_checks")
      .insert({
        monitor_id: monitores.A,
        user_id: bia.id,
        provider: "travelpayouts",
        checked_at: noDia(6),
        // Buscas por data do piloto antigo, gravadas em price_checks: contam no mesmo teto.
        near_provider: "serpapi",
        near_requests: 238 - usadas,
      });
    expect(ins.error).toBeNull();
    // Só a rota do Rio é checada: o calendário gasta 1 e sobra 1.
    await admin().from("price_monitors").update({ active: false }).eq("id", monitores.C);
    await ciclo(7);
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    // Sobra 1 busca: uma data sai; as outras ficam sem busca, com o motivo na checagem.
    expect(buscas("google_flights")).toHaveLength(1);
    expect((await checagens(7)).map((c) => c.near_skipped)).toContain("cota do mês");
    expect(await buscasNoMes()).toBe(240);
  });

  it("linha 8 (dia 8): com o teto do mês alcançado, nem o calendário busca; o Travelpayouts segue normal", async () => {
    await ciclo(8);
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"))).toEqual([]);
    expect((await calendarios(8)).map((l) => [l.requests, l.error])).toEqual([[0, "cota do mês"]]);
    const feitas = await checagens(8);
    expect(feitas).toHaveLength(2);
    for (const c of feitas) {
      expect(c.error).toBeNull();
      expect(Number(c.dates_with_data)).toBeGreaterThan(0);
    }
    expect(feitas.map((c) => c.near_skipped)).toContain("cota do mês");
  });

  it("a contagem de buscas do mês mostrada à pessoa soma calendário, buscas por data e o piloto antigo", async () => {
    const { pilotComparison } = await import("@/lib/prices/repo");
    expect((await pilotComparison(bia.id, noDia(8))).serpUsedThisMonth).toBe(240);
  });

  it("a pessoa lê as próprias linhas e não consegue alterá-las", async () => {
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

// Abril é mês novo: a cota recomeça. Só a rota do Rio (monitores A e B) está ativa.
describe("linha 10: falha do Google nunca derruba a checagem normal", () => {
  /** Falha plantada nas chamadas ao banco para a tabela do piloto, por método HTTP. */
  const banco = { falhar: null as "GET" | "POST" | null };
  const chave = "chave-serpapi-ficticia";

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

  async function monitorA() {
    const { data, error } = await admin()
      .from("price_monitors")
      .select("*")
      .eq("id", monitores.A)
      .single();
    expect(error).toBeNull();
    return data as Parameters<typeof rodarGoogleDoDia>[1];
  }

  async function normais(n: number) {
    const feitas = await checagens(n);
    expect(feitas).toHaveLength(2);
    for (const c of feitas) {
      expect(c.error).toBeNull();
      expect(Number(c.dates_with_data)).toBeGreaterThan(0);
    }
    return feitas;
  }

  it("duas checagens do mesmo monitor ao mesmo tempo: um calendário só, e cada data é buscada uma vez", async () => {
    rede.chamadas = [];
    const m = await monitorA();
    const [a, b] = await Promise.all([
      rodarGoogleDoDia(admin(), m, chave, noDia(40), 0, []),
      rodarGoogleDoDia(admin(), m, chave, noDia(40), 0, []),
    ]);
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    expect(await calendarios(40)).toHaveLength(1);
    const datas = [...a.datas, ...b.datas].map((d) => d.target.date);
    expect(new Set(datas).size).toBe(datas.length);
  });

  it("o banco não grava na tabela do piloto: nenhuma busca no Google, a checagem normal roda e a falha fica registrada", async () => {
    banco.falhar = "POST";
    await ciclo(41);
    banco.falhar = null;
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"))).toEqual([]);
    await normais(41);
    const falhas = await admin()
      .from("registro_falhas")
      .select("origem")
      .eq("origem", "precos:piloto-do-calendario");
    expect((falhas.data ?? []).length).toBeGreaterThan(0);
  });

  it("o banco não deixa nem contar a cota: nenhuma busca no Google e a checagem normal roda", async () => {
    banco.falhar = "GET";
    await ciclo(42);
    banco.falhar = null;
    expect(rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"))).toEqual([]);
    const feitas = await normais(42);
    expect(feitas.map((c) => c.near_skipped)).toContain("falha na rodada do Google");
  });

  it("o calendário não responde: fica contado, não há segunda tentativa nem busca por data, e a checagem normal roda", async () => {
    const guardado = serp.calendario;
    serp.calendario = () => {
      throw new Error("conexão cortada");
    };
    await ciclo(43);
    serp.calendario = guardado;
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    expect(buscas("google_flights")).toHaveLength(0);
    expect(await calendarios(43)).toMatchObject([{ requests: 1, error: "sem resposta" }]);
    await normais(43);
  });

  it("a busca por data falha: a data fica com o preço do Travelpayouts e a falha fica anotada", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada instanceof Request ? entrada.url : entrada);
      if (url.includes("engine=google_flights&")) return json({ error: "fora do ar" }, 500);
      return real(entrada, init);
    });
    await ciclo(44);
    vi.stubGlobal("fetch", real);
    await normais(44);
    const datas = (await linhasDoDia(44)).filter((l) => l.range_start === l.range_end);
    expect(datas.length).toBeGreaterThan(0);
    for (const l of datas)
      expect(l).toMatchObject({ requests: 1, error: "falha na consulta", dates_priced: 0 });
    const obs = await admin()
      .from("price_observations")
      .select("provider")
      .eq("user_id", bia.id)
      .eq("observed_at", noDia(44));
    expect(new Set((obs.data ?? []).map((o) => o.provider))).toEqual(new Set(["travelpayouts"]));
  });

  it("com a SerpApi lenta, nem a segunda tentativa do calendário nem as buscas por data saem (o Google não segura a checagem)", async () => {
    rede.chamadas = [];
    await admin().from("price_monitors").update({ active: true }).eq("id", monitores.C);
    const { data } = await admin()
      .from("price_monitors")
      .select("*")
      .eq("id", monitores.C)
      .single();
    // Relógio falso: cada leitura da hora anda 7 segundos.
    let t = Date.parse(noDia(45));
    const relogio = () => (t += 7000);
    const feito = await rodarGoogleDoDia(
      admin(),
      data as Parameters<typeof rodarGoogleDoDia>[1],
      chave,
      noDia(45),
      0,
      [],
      fetch,
      relogio,
    );
    // Passado o prazo, as buscas por data também não saem nesta checagem.
    expect(feito).toEqual({ datas: [], motivo: "sem tempo" });
    expect(buscas("google_flights_calendar")).toHaveLength(1);
    expect((await calendarios(45)).filter((l) => l.monitor_id === monitores.C)).toMatchObject([
      { requests: 1, time_filter: null, error: SEM_RESULTADO },
    ]);
  });
});

describe("linha 9: a tentativa sem o filtro de direto não se repete todo dia", () => {
  const soC = async (n: number) => {
    await ciclo(n);
    return buscas("google_flights_calendar")
      .filter((u) => u.searchParams.get("departure_id") === "CGH")
      .map((u) => u.searchParams.get("stops"));
  };

  it("quando a tentativa sem filtro funciona, nos dias seguintes a rota já busca sem filtro (1 busca por dia)", async () => {
    const guardado = serp.calendario;
    // CGH→SDU só tem calendário sem o filtro de voo direto.
    serp.calendario = (url) =>
      url.searchParams.get("departure_id") === "CGH" && url.searchParams.has("stops")
        ? { search_metadata: { status: "Success" }, error: SEM_RESULTADO }
        : calendarioCheio(
            url.searchParams.get("date_range_start") ?? "",
            url.searchParams.get("date_range_end") ?? "",
          );
    expect(await soC(60)).toEqual(["1", null]);
    expect((await calendarios(60)).filter((l) => l.monitor_id === monitores.C)).toMatchObject([
      { requests: 2, time_filter: "sem filtro de direto", error: null, dates_priced: 91 },
    ]);
    expect(await soC(61)).toEqual([null]);
    expect((await calendarios(61)).filter((l) => l.monitor_id === monitores.C)).toMatchObject([
      { requests: 1, time_filter: "sem filtro de direto", error: null },
    ]);
    serp.calendario = guardado;
  });

  it("quando a tentativa sem filtro falha, só se repete depois de 7 dias", async () => {
    // Dia 70: mais de 7 dias depois da última tentativa. Tenta as duas e falha.
    expect(await soC(70)).toEqual(["1", null]);
    expect(await soC(71)).toEqual(["1"]);
    expect(await soC(77)).toEqual(["1"]);
    expect(await soC(78)).toEqual(["1", null]);
  });
});

describe("linha 1: um calendário por rota por dia, mesmo se o monitor mais antigo for pausado", () => {
  it("pausar o monitor que guardou o calendário do dia não faz a rota buscar o calendário de novo", async () => {
    await ciclo(90);
    expect(
      buscas("google_flights_calendar").filter((u) => u.searchParams.get("departure_id") === "SDU"),
    ).toHaveLength(1);
    await admin().from("price_monitors").update({ active: false }).eq("id", monitores.A);
    await ciclo(90, 60);
    await admin().from("price_monitors").update({ active: true }).eq("id", monitores.A);
    expect(buscas("google_flights_calendar")).toHaveLength(0);
  });
});

/** Buscas da SerpApi contadas no mês de março: tabela do piloto + piloto antigo. */
async function buscasNoMes() {
  const db = admin();
  const [novas, antigas] = await Promise.all([
    db
      .from("price_calendar_pilot")
      .select("requests")
      .eq("user_id", bia.id)
      .lt("checked_at", "2027-04-01T00:00:00Z"),
    db
      .from("price_checks")
      .select("near_requests")
      .eq("user_id", bia.id)
      .eq("near_provider", "serpapi")
      .lt("checked_at", "2027-04-01T00:00:00Z"),
  ]);
  expect(novas.error).toBeNull();
  expect(antigas.error).toBeNull();
  return (
    (novas.data ?? []).reduce((n, r) => n + Number(r.requests ?? 0), 0) +
    (antigas.data ?? []).reduce((n, r) => n + Number(r.near_requests ?? 0), 0)
  );
}
