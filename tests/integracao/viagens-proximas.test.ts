// Uma viagem próxima por dia no Google (regra aprovada pelo dono em 25/12/2026), com a
// SerpApi falsa. Cada "linha N" é uma linha da tabela aprovada; a escolha da viagem, só com
// contas, está em src/lib/prices/viagens-proximas.test.ts.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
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

// Segunda-feira, meio-dia em São Paulo.
const DIA_1 = "2027-03-01T15:00:00Z";
const noDia = (n: number, minutos = 0) =>
  new Date(Date.parse(DIA_1) + (n - 1) * 86_400_000 + minutos * 60_000).toISOString();
const dataDoDia = (n: number) => addDays("2027-03-01", n - 1);

/** Preço do Google (em reais) por data; o resto sai a R$ 930. */
const google = new Map<string, number>();
let saldo = 100;

const voo = (data: string, origem: string, destino: string, price: number) => ({
  flights: [
    {
      departure_airport: { id: origem, time: `${data} 13:10` },
      arrival_airport: { id: destino, time: `${data} 14:15` },
      flight_number: "G3 1001",
    },
  ],
  total_duration: 65,
  price,
});
function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json") return json({ total_searches_left: saldo });
  const q = (k: string) => url.searchParams.get(k) ?? "";
  if (q("engine") !== "google_flights_calendar") {
    const data = q("outbound_date");
    return json({
      best_flights: [voo(data, q("departure_id"), q("arrival_id"), google.get(data) ?? 930)],
      search_metadata: { google_flights_url: `https://www.google.com/travel/flights?d=${data}` },
    });
  }
  const prices = [];
  for (let d = q("date_range_start"); d <= q("date_range_end"); d = addDays(d, 1))
    prices.push({ outbound_date: d, price: 300 });
  return json({ search_parameters: { currency: "BRL" }, prices });
}
/** A fonte grátis: um voo às 13h por R$ 276 em qualquer data. */
function travelpayoutsFalso(url: URL) {
  const q = (k: string) => url.searchParams.get(k);
  return json({
    success: true,
    currency: "brl",
    data: [
      {
        origin: q("origin"),
        destination: q("destination"),
        price: 276,
        airline: "G3",
        flight_number: "1031",
        departure_at: `${q("departure_at")}T13:00:00-03:00`,
        transfers: 0,
        duration_to: 65,
      },
    ],
  });
}

const pessoas: PessoaTeste[] = [];
beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": travelpayoutsFalso,
    "serpapi.com": serpapiFalsa,
  }),
);
beforeEach(() => {
  google.clear();
  saldo = 100;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

/** Mora no Rio, com os monitores semanais dos dois sentidos (dom/seg e qui/sex). */
async function pessoa() {
  // O agendador roda todo mundo: as pessoas dos testes anteriores saem da conta.
  for (const p of pessoas)
    expect((await admin().from("price_monitors").delete().eq("user_id", p.id)).error).toBeNull();
  const p = await novaPessoa("viagem-proxima");
  pessoas.push(p);
  entrarComo(p);
  const perfil = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id)
    .select("id");
  expect(perfil.error).toBeNull();
  expect(perfil.data).toHaveLength(1);
  await saveIntegration(p.id, "travelpayouts", "token-tp-ficticio", true);
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  await monitor(p.id, "SDU", "CGH", [0, 1]);
  await monitor(p.id, "CGH", "SDU", [4, 5]);
  return p.id;
}
async function monitor(userId: string, origin: string, destination: string, dias: number[]) {
  const { error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: userId,
      kind: "weekly",
      origin,
      destination,
      rule: {
        kind: "weekly",
        slots: dias.map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
      },
      horizon_weeks: 8,
      target_cents: 25000,
      margin_cents: 1000,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: DIA_1,
    });
  expect(error).toBeNull();
}
/** Compra todas as pernas dos próximos 3 meses, menos as dos dias em `falta`. */
async function comprouTudoMenos(userId: string, falta: string[], onibus: string[] = []) {
  const b = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator: "TESTE1", airline: "G3", status: "active" })
    .select("id")
    .single();
  const o = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator: "TESTE2", airline: "BUS", status: "active" })
    .select("id")
    .single();
  expect([b.error, o.error]).toEqual([null, null]);
  const voos = [];
  for (let s = 0; s < 13; s++)
    for (const [dia, origin, destination] of [
      [addDays("2027-02-28", s * 7), "SDU", "CGH"],
      [addDays("2027-03-04", s * 7), "CGH", "SDU"],
    ]) {
      if (falta.includes(dia)) continue;
      const bus = onibus.includes(dia);
      voos.push({
        user_id: userId,
        booking_id: (bus ? o : b).data!.id,
        airline: bus ? "BUS" : "G3",
        origin,
        destination,
        departs_at: `${dia}T22:50:00-03:00`,
      });
    }
  expect((await admin().from("flights").insert(voos)).error).toBeNull();
}

async function ciclo(userId: string, n: number, minutos = 0) {
  rede.chamadas = [];
  const vence = await admin()
    .from("price_monitors")
    .update({ next_check_at: noDia(n, minutos) })
    .eq("user_id", userId);
  expect(vence.error).toBeNull();
  await runTick({ now: noDia(n, minutos), recordTick: false });
}
/** Datas buscadas no Google neste ciclo: as próximas (até 60 dias) e as distantes. */
function buscadas(n: number) {
  const datas = rede
    .para("serpapi.com")
    .map((c) => new URL(c.url).searchParams.get("outbound_date"))
    .filter((d): d is string => Boolean(d))
    .sort();
  const limite = addDays(dataDoDia(n), 60);
  return { perto: datas.filter((d) => d < limite), longe: datas.filter((d) => d > limite) };
}

// Ida de 21/03 de ônibus; volta de 08/04 sem compra.
const ONIBUS = "2027-03-21";
const FALTA = "2027-04-08";

it("linhas 1, 2, 3 e 4: uma viagem por dia, dois dias de voo; a comprada de avião nunca", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [FALTA], [ONIBUS]);
  google.set("2027-03-22", 345);

  // Nenhuma foi vista: a mais próxima primeiro, o dia do ônibus e o seguinte.
  await ciclo(id, 1);
  expect(buscadas(1).perto).toEqual(["2027-03-21", "2027-03-22"]);
  // No dia seguinte, a que ainda não foi vista: a quinta e a sexta da volta que falta.
  await ciclo(id, 2);
  expect(buscadas(2).perto).toEqual(["2027-04-08", "2027-04-09"]);
  // A do ônibus saiu por R$ 345 há 2 dias: ainda não volta. A vez livre é da cara.
  await ciclo(id, 3);
  expect(buscadas(3).perto).toEqual(["2027-04-08", "2027-04-09"]);
  await ciclo(id, 4);
  // Há 4 dias: volta.
  await ciclo(id, 5);
  expect(buscadas(5).perto).toEqual(["2027-03-21", "2027-03-22"]);

  const linhas = await admin()
    .from("price_calendar_pilot")
    .select("range_start, fields, requests, error")
    .eq("user_id", id)
    .eq("round_date", dataDoDia(1))
    .like("fields", "viagem proxima%")
    .order("range_start");
  expect(linhas.data).toEqual([
    {
      range_start: "2027-03-21",
      fields: "viagem proxima; menor_centavos=93000",
      requests: 1,
      error: null,
    },
    {
      range_start: "2027-03-22",
      fields: "viagem proxima; menor_centavos=34500",
      requests: 1,
      error: null,
    },
  ]);
});

it("no mesmo dia, outra checagem não busca outra viagem, e o preço do Google continua valendo", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [FALTA], [ONIBUS]);
  await ciclo(id, 1);
  expect(buscadas(1).perto).toHaveLength(2);
  await ciclo(id, 1, 5);
  expect(buscadas(1).perto).toEqual([]);
  const obs = await admin()
    .from("price_observations")
    .select("flight_date, provider, price_cents, price_checks!inner(checked_at)")
    .eq("user_id", id)
    .eq("price_checks.checked_at", noDia(1, 5))
    .in("flight_date", ["2027-03-21", "2027-03-22"])
    .order("flight_date");
  expect(obs.data?.map((o) => [o.flight_date, o.provider, o.price_cents])).toEqual([
    ["2027-03-21", "serpapi", 93000],
    ["2027-03-22", "serpapi", 93000],
  ]);
});

it("sem voo nos horários dele no Google, a fonte grátis também não volta no mesmo dia", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [], [ONIBUS]);
  const janela = await admin()
    .from("price_monitors")
    .update({
      // O voo do Google sai às 13h10; o da fonte grátis, às 13h.
      rule: {
        kind: "weekly",
        slots: [0, 1].map((weekday) => ({ weekday, from: "12:00", to: "13:05" })),
      },
    })
    .eq("user_id", id)
    .eq("origin", "SDU");
  expect(janela.error).toBeNull();
  await ciclo(id, 1);
  expect(buscadas(1).perto).toEqual(["2027-03-21", "2027-03-22"]);
  await ciclo(id, 1, 5);
  const obs = await admin()
    .from("price_observations")
    .select("flight_date, provider")
    .eq("user_id", id)
    .in("flight_date", ["2027-03-21", "2027-03-22"]);
  expect(obs.data).toEqual([]);
});

it("monitor que só roda na segunda não prende a vez nos outros dias", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [FALTA], [ONIBUS]);
  const semanal = await admin()
    .from("price_monitors")
    .update({ frequency: "weekly" })
    .eq("user_id", id)
    .eq("origin", "SDU");
  expect(semanal.error).toBeNull();
  // Terça: a viagem mais próxima é do monitor de segunda; a vez passa para a outra.
  await ciclo(id, 2);
  expect(buscadas(2).perto).toEqual(["2027-04-08", "2027-04-09"]);
});

it("com as 4 distantes já feitas, ônibus cadastrado depois espera o dia seguinte", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, ["2027-05-06", "2027-05-13", "2027-05-09", "2027-05-16"]);
  await ciclo(id, 1);
  expect(buscadas(1)).toMatchObject({ perto: [] });
  expect(buscadas(1).longe).toHaveLength(4);
  const apagado = await admin()
    .from("flights")
    .delete()
    .eq("user_id", id)
    .eq("departs_at", "2027-04-09T01:50:00Z");
  expect(apagado.error).toBeNull();
  await ciclo(id, 1, 5);
  expect(buscadas(1).perto).toEqual([]);
  await ciclo(id, 2);
  expect(buscadas(2).perto).toEqual(["2027-04-08", "2027-04-09"]);
});

it("o dia inteiro cabe em 7 buscas: 2 de calendário, 2 da viagem próxima e 3 distantes", async () => {
  const id = await pessoa();
  await ciclo(id, 1);
  const buscas = rede.para("serpapi.com").filter((c) => new URL(c.url).pathname === "/search.json");
  expect(buscadas(1).perto).toHaveLength(2);
  expect(buscadas(1).longe).toHaveLength(3);
  expect(buscas).toHaveLength(7);
});

it("linha 5: semana marcada com Não viajo não é olhada", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [FALTA]);
  const marca = await admin()
    .from("trechos_sem_viagem")
    .insert({ user_id: id, de: "São Paulo", para: "Rio de Janeiro", dia: FALTA });
  expect(marca.error).toBeNull();
  await ciclo(id, 1);
  expect(buscadas(1).perto).toEqual([]);
});

it("linhas 6 e 7: vale o preço do Google; no alvo no dia seguinte ao ônibus, avisa que vale trocar", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [], [ONIBUS]);
  google.set("2027-03-21", 345).set("2027-03-22", 248);
  await ciclo(id, 1);
  const obs = await admin()
    .from("price_observations")
    .select("flight_date, provider, price_cents")
    .eq("user_id", id)
    .in("flight_date", ["2027-03-21", "2027-03-22"])
    .order("flight_date");
  // A fonte grátis dizia R$ 276 nas duas datas.
  expect(obs.data).toEqual([
    { flight_date: "2027-03-21", provider: "serpapi", price_cents: 34500 },
    { flight_date: "2027-03-22", provider: "serpapi", price_cents: 24800 },
  ]);
  const { pendingPriceEvents } = await import("@/lib/prices/jobs");
  const avisos = await admin()
    .from("price_alerts")
    .update({ sent_at: null, last_attempt_at: null, attempts: 0 })
    .eq("user_id", id)
    .select("flight_date, price_cents");
  expect(avisos.data).toContainEqual({ flight_date: "2027-03-22", price_cents: 24800 });
  const trechos = [
    {
      airline: "BUS",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-03-22T01:50:00Z",
      status: "active",
    },
  ];
  const eventos = await pendingPriceEvents(
    admin(),
    noDia(1),
    () => "America/Sao_Paulo",
    () => trechos,
  );
  const meu = eventos.find((e) => e.userId === id);
  expect(`${meu?.event.title} ${meu?.event.body}`).toContain("vale trocar");
});

it("linha 8: com as 240 buscas do mês gastas, o Google para", async () => {
  const id = await pessoa();
  await comprouTudoMenos(id, [FALTA], [ONIBUS]);
  const { data: m } = await admin()
    .from("price_monitors")
    .select("id")
    .eq("user_id", id)
    .limit(1)
    .single();
  const gastas = await admin().from("price_calendar_pilot").insert({
    user_id: id,
    monitor_id: m!.id,
    round_date: "2027-02-28",
    checked_at: "2027-03-01T03:00:00Z",
    range_start: "2027-04-29",
    range_end: "2027-07-28",
    requests: 240,
  });
  expect(gastas.error).toBeNull();
  await ciclo(id, 1);
  expect(buscadas(1)).toEqual({ perto: [], longe: [] });
});
