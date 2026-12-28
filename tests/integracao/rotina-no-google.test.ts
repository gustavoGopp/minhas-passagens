// "Google toda manhã, grátis" (escolha do dono em 28/12/2026), com a SerpApi falsa: o
// calendário nos horários da rotina, a busca do voo no que cabe no teto e nada da fonte grátis.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, weekday } from "@/lib/holidays/dates";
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
const { precosVistos } = await import("@/lib/semanas/precos");
const { rotinaDaPessoa } = await import("@/lib/semanas/repo");
const { performCheck, getMonitor } = await import("@/lib/prices/repo");

// Segunda-feira, 1º/03/2027, 7h em São Paulo.
const MANHA = "2027-03-01T10:00:00Z";
const depois = (dias: number, minutos = 0) =>
  new Date(Date.parse(MANHA) + dias * 86_400_000 + minutos * 60_000).toISOString();

/** Preço do calendário por data; o resto sai a R$ 304. */
const calendario = new Map<string, number>();
/** Preço do voo por data; o resto acompanha o calendário. */
const voos = new Map<string, number>();
let saldo = 250;
let foraDoAr = false;

function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json") return json({ total_searches_left: saldo });
  const q = (k: string) => url.searchParams.get(k) ?? "";
  if (foraDoAr) return json({ error: "pane" }, 503);
  if (q("engine") === "google_flights_calendar") {
    const prices = [];
    for (let d = q("date_range_start"); d <= q("date_range_end"); d = addDays(d, 1))
      prices.push({ outbound_date: d, price: calendario.get(d) ?? 304 });
    return json({ search_parameters: { currency: "BRL" }, prices });
  }
  const data = q("outbound_date");
  const hora = [4, 0].includes(weekday(data)) ? "19:10" : "06:10";
  return json({
    best_flights: [
      {
        flights: [
          {
            departure_airport: { id: q("departure_id"), time: `${data} ${hora}` },
            arrival_airport: { id: q("arrival_id"), time: `${data} ${hora}` },
            flight_number: "G3 1001",
          },
        ],
        total_duration: 65,
        price: voos.get(data) ?? calendario.get(data) ?? 304,
      },
    ],
  });
}

const pessoas: PessoaTeste[] = [];
beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": () => {
      throw new Error("a fonte grátis não entra na rotina");
    },
    "serpapi.com": serpapiFalsa,
  }),
);
beforeEach(() => {
  calendario.clear();
  voos.clear();
  saldo = 250;
  foraDoAr = false;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

const IDA = [
  { weekday: 0, from: "12:00", to: "23:59" },
  { weekday: 1, from: "00:00", to: "08:00" },
];
const VOLTA = [
  { weekday: 4, from: "18:00", to: "23:59" },
  { weekday: 5, from: "00:00", to: "13:00" },
];

async function pessoa() {
  for (const p of pessoas) await admin().from("price_monitors").delete().eq("user_id", p.id);
  const p = await novaPessoa("manha");
  pessoas.push(p);
  entrarComo(p);
  const perfil = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id);
  expect(perfil.error).toBeNull();
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  const ida = await monitor(p.id, "SDU", "CGH", IDA);
  const volta = await monitor(p.id, "CGH", "SDU", VOLTA);
  return { id: p.id, ida, volta };
}
async function monitor(user_id: string, origin: string, destination: string, slots: object[]) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id,
      kind: "weekly",
      origin,
      destination,
      rule: { kind: "weekly", slots },
      horizon_weeks: 21,
      target_cents: 25000,
      margin_cents: 1000,
      airlines: ["LA", "G3"],
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: MANHA,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}
async function ciclo(now: string, userId: string) {
  rede.chamadas = [];
  const vence = await admin()
    .from("price_monitors")
    .update({ next_check_at: now })
    .eq("user_id", userId);
  expect(vence.error).toBeNull();
  // A volta checa por último: sem isto, a ordem (e quem fica com as buscas) varia.
  const antes = await admin()
    .from("price_monitors")
    .update({ next_check_at: new Date(Date.parse(now) - 60_000).toISOString() })
    .eq("user_id", userId)
    .eq("origin", "SDU");
  expect(antes.error).toBeNull();
  await runTick({ now, recordTick: false });
}
function buscas() {
  const urls = rede
    .para("serpapi.com")
    .map((c) => new URL(c.url).searchParams)
    .filter((q) => q.get("engine"));
  const doTipo = (engine: string) => urls.filter((q) => q.get("engine") === engine);
  return { calendarios: doTipo("google_flights_calendar"), voos: doTipo("google_flights") };
}
const vistos = async (userId: string, now: string) =>
  precosVistos(admin(), userId, await rotinaDaPessoa(admin(), userId), now, "2027-07-29");
const daData = async (userId: string, now: string, date: string) =>
  (await vistos(userId, now)).filter((p) => p.date === date);

describe("a manhã da rotina", () => {
  it("4 calendários nos horários e companhias da pessoa, e o preço de todas as datas", async () => {
    const p = await pessoa();
    await ciclo(MANHA, p.id);
    const { calendarios, voos: abertos } = buscas();
    expect(
      calendarios.map((q) => `${q.get("departure_id")} ${q.get("outbound_times")}`).sort(),
    ).toEqual(["CGH 0,12", "CGH 18,23", "SDU 0,7", "SDU 12,23"]);
    for (const q of calendarios)
      expect(Object.fromEntries(q)).toMatchObject({
        date_range_start: "2027-03-01",
        date_range_end: "2027-07-29",
        include_airlines: "G3,LA",
        stops: "1",
      });
    // Nada cabe no teto: nenhuma busca de voo.
    expect(abertos).toHaveLength(0);

    const precos = await vistos(p.id, depois(0, 30));
    const datas = precos.filter((x) => x.monitorId === p.volta).map((x) => x.date);
    for (let d = "2027-03-04"; d <= "2027-07-29"; d = addDays(d, 7)) expect(datas).toContain(d);
    expect(precos.every((x) => x.cents === 30400 && x.time === null)).toBe(true);
    // Nenhum aviso, e nenhum preço da fonte grátis gravado.
    const obs = await admin().from("price_observations").select("id").eq("user_id", p.id);
    expect(obs.data).toEqual([]);
    const m = await getMonitor(p.id, p.volta);
    expect(m?.last_error).toBeNull();
  });

  it("no que cabe no teto, abre o voo: companhia, hora e aviso; o voo mais caro desmente", async () => {
    const p = await pessoa();
    calendario.set("2027-03-18", 242).set("2027-03-25", 250);
    voos.set("2027-03-18", 304);
    await ciclo(MANHA, p.id);
    expect(
      buscas()
        .voos.map((q) => q.get("outbound_date"))
        .sort(),
    ).toEqual(["2027-03-18", "2027-03-25"]);
    expect(await daData(p.id, depois(0, 30), "2027-03-18")).toMatchObject([
      { cents: 30400, time: "19:10", airline: "G3" },
    ]);
    expect(await daData(p.id, depois(0, 30), "2027-03-25")).toMatchObject([
      { cents: 25000, time: "19:10" },
    ]);
    const avisos = await admin()
      .from("price_alerts")
      .select("flight_date, price_cents")
      .eq("user_id", p.id);
    expect(avisos.data).toEqual([{ flight_date: "2027-03-25", price_cents: 25000 }]);
  });

  it("no mesmo dia, a segunda checagem não gasta busca nem perde o que já viu", async () => {
    const p = await pessoa();
    calendario.set("2027-03-25", 250);
    await ciclo(MANHA, p.id);
    await ciclo(depois(0, 60), p.id);
    expect(buscas()).toEqual({ calendarios: [], voos: [] });
    const [aberto] = await daData(p.id, depois(0, 90), "2027-03-25");
    expect(aberto).toMatchObject({ cents: 25000, time: "19:10" });
    // A hora é a da busca de verdade, e não a da checagem que a reaproveitou.
    expect(Date.parse(aberto.vistoEm)).toBe(Date.parse(MANHA));
    expect(await daData(p.id, depois(0, 90), "2027-04-01")).toMatchObject([{ cents: 30400 }]);
  });

  it("no dia em que o app novo entra no ar, o calendário antigo do dia não conta", async () => {
    const p = await pessoa();
    const antigo = await admin().from("price_calendar_pilot").insert({
      user_id: p.id,
      monitor_id: p.volta,
      round_date: "2027-03-01",
      checked_at: MANHA,
      range_start: "2027-05-01",
      range_end: "2027-07-29",
      requests: 1,
    });
    expect(antigo.error).toBeNull();
    await ciclo(depois(0, 240), p.id);
    expect(buscas().calendarios).toHaveLength(4);
    expect(await daData(p.id, depois(0, 270), "2027-04-01")).toMatchObject([{ cents: 30400 }]);
  });

  it("o Google falhou: fica o de ontem, com a data; a checagem seguinte tenta mais uma vez", async () => {
    const p = await pessoa();
    await ciclo(MANHA, p.id);
    foraDoAr = true;
    await ciclo(depois(1), p.id);
    expect(buscas().calendarios).toHaveLength(4);
    const [ontem] = await daData(p.id, depois(1, 30), "2027-04-01");
    expect(ontem.vistoEm.slice(0, 10)).toBe("2027-03-01");
    expect((await getMonitor(p.id, p.volta))?.last_error).toMatch(/^O Google não respondeu/);
    foraDoAr = false;
    calendario.set("2027-04-01", 290);
    await ciclo(depois(1, 60), p.id);
    expect(buscas().calendarios).toHaveLength(4);
    expect(await daData(p.id, depois(1, 90), "2027-04-01")).toMatchObject([{ cents: 29000 }]);
    expect((await getMonitor(p.id, p.volta))?.last_error).toBeNull();
  });

  it("sem saldo na SerpApi, nada é buscado e a tela sabe por quê", async () => {
    const p = await pessoa();
    saldo = 0;
    await ciclo(MANHA, p.id);
    expect(buscas()).toEqual({ calendarios: [], voos: [] });
    expect((await getMonitor(p.id, p.ida))?.last_error).toMatch(/buscas do mês no Google/);
  });

  it("a passagem comprada não gasta busca de voo", async () => {
    const p = await pessoa();
    calendario.set("2027-03-18", 242);
    const b = await admin()
      .from("bookings")
      .insert({ user_id: p.id, locator: "TESTE1", airline: "G3", status: "active" })
      .select("id")
      .single();
    const f = await admin().from("flights").insert({
      user_id: p.id,
      booking_id: b.data!.id,
      airline: "G3",
      origin: "CGH",
      destination: "SDU",
      departs_at: "2027-03-18T19:10:00-03:00",
    });
    expect(f.error).toBeNull();
    await ciclo(MANHA, p.id);
    expect(buscas().voos).toHaveLength(0);
  });

  it("a semana marcada com 'Não viajo' não gasta busca de voo", async () => {
    const p = await pessoa();
    calendario.set("2027-03-18", 242);
    const marca = await admin()
      .from("trechos_sem_viagem")
      .insert({ user_id: p.id, de: "São Paulo", para: "Rio de Janeiro", dia: "2027-03-18" });
    expect(marca.error).toBeNull();
    await ciclo(MANHA, p.id);
    expect(buscas().voos).toHaveLength(0);
  });

  it("com o ônibus comprado, o voo no teto ainda é aberto: pode valer trocar", async () => {
    const p = await pessoa();
    calendario.set("2027-03-18", 242);
    const b = await admin()
      .from("bookings")
      .insert({ user_id: p.id, locator: "TESTE2", airline: "BUS", status: "active" })
      .select("id")
      .single();
    const f = await admin().from("flights").insert({
      user_id: p.id,
      booking_id: b.data!.id,
      airline: "BUS",
      origin: "CGH",
      destination: "SDU",
      departs_at: "2027-03-18T22:50:00-03:00",
    });
    expect(f.error).toBeNull();
    await ciclo(MANHA, p.id);
    expect(buscas().voos).toHaveLength(1);
  });

  it("'Verificar agora' num trecho pergunta na hora pelos dias dele, mesmo já olhados", async () => {
    const p = await pessoa();
    await ciclo(MANHA, p.id);
    const m = await getMonitor(p.id, p.volta);
    for (const [minutos, reais] of [
      [20, 299],
      [40, 255],
    ]) {
      rede.chamadas = [];
      voos.set("2027-03-18", reais);
      const r = await performCheck(admin(), m!, null, depois(0, minutos), [
        "2027-03-18",
        "2027-03-19",
      ]);
      expect(r.ok).toBe(true);
      expect(buscas().calendarios).toHaveLength(0);
      expect(buscas().voos).toHaveLength(2);
      expect(await daData(p.id, depois(0, minutos + 1), "2027-03-18")).toMatchObject([
        { cents: reais * 100, time: "19:10" },
      ]);
    }
  });
});
