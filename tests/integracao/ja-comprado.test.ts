// Tabela 2 da segunda entrega: preço do que a pessoa já comprou não vira aviso nem gasta
// busca no Google. As contas puras estão em src/lib/prices/resolvidas.test.ts.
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

// Segunda-feira, meio-dia em São Paulo. A ida da semana que vem é 07/03 (dom) ou 08/03 (seg).
const AGORA = "2027-03-01T15:00:00Z";
// Uma ida dentro da faixa do Google (2 a 5 meses à frente).
const LONGE = { domingo: "2027-05-09", segunda: "2027-05-10" };

function tpFalso(url: URL) {
  const [origin, destination] = ["origin", "destination"].map((k) => url.searchParams.get(k));
  const data = url.searchParams.get("departure_at");
  const voo = {
    origin,
    destination,
    price: 199,
    airline: "G3",
    flight_number: "1000",
    departure_at: `${data}T13:00:00-03:00`,
    transfers: 0,
    duration_to: 65,
  };
  return json({ success: true, currency: "brl", data: [voo] });
}
let precoLonge = 100;
const vooDoGoogle = (url: URL, data: string) => ({
  flights: [
    {
      departure_airport: { id: url.searchParams.get("departure_id"), time: `${data} 13:00` },
      arrival_airport: { id: url.searchParams.get("arrival_id"), time: `${data} 14:05` },
      flight_number: "G3 1000",
    },
  ],
  total_duration: 65,
  price: 199,
});
function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json") return json({ total_searches_left: 250 });
  // Na semana que vem, os dois cabem no teto; nas outras datas, a busca por data não acha voo.
  const perto = (d: string) => d < "2027-03-09";
  const data = url.searchParams.get("outbound_date") ?? "";
  if (url.searchParams.get("engine") !== "google_flights_calendar")
    return json({ best_flights: perto(data) ? [vooDoGoogle(url, data)] : [] });
  const prices = [];
  const fim = url.searchParams.get("date_range_end") ?? "";
  for (let d = url.searchParams.get("date_range_start") ?? ""; d <= fim; d = addDays(d, 1))
    prices.push({
      outbound_date: d,
      price: Object.values(LONGE).includes(d) ? precoLonge : perto(d) ? 199 : 300,
    });
  return json({ search_parameters: { currency: "BRL" }, prices });
}

const pessoas: PessoaTeste[] = [];
beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": tpFalso,
    "serpapi.com": serpapiFalsa,
  }),
);
beforeEach(() => {
  rede.chamadas = [];
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

const JANELA = { from: "00:00", to: "23:59" };
async function pessoa(opcoes: { google?: boolean } = {}) {
  const p = await novaPessoa("ja-comprado");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "travelpayouts", "token-tp-ficticio", true);
  if (opcoes.google) await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  return p.id;
}
async function monitor(userId: string, origin: string, destination: string, dias: number[]) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: userId,
      kind: "weekly",
      origin,
      destination,
      rule: { kind: "weekly", slots: dias.map((weekday) => ({ weekday, ...JANELA })) },
      horizon_weeks: 1,
      target_cents: 25000,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: AGORA,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}
async function comprou(userId: string, departs_at: string, over: Record<string, string> = {}) {
  const { status = "active", ...voo } = over;
  const b = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator: "TESTE1", airline: voo.airline ?? "G3", status })
    .select("id")
    .single();
  expect(b.error).toBeNull();
  const f = await admin()
    .from("flights")
    .insert({
      booking_id: b.data!.id,
      user_id: userId,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at,
      ...voo,
    });
  expect(f.error).toBeNull();
}
async function datasAvisadas(monitorId: string) {
  const { data, error } = await admin()
    .from("price_alerts")
    .select("flight_date")
    .eq("monitor_id", monitorId)
    .order("flight_date");
  expect(error).toBeNull();
  return (data ?? []).map((a) => a.flight_date as string);
}
const ciclo = () => runTick({ now: AGORA, recordTick: false });

describe("tabela 2: avisos de preço do que já foi comprado", () => {
  it("linhas 1 a 3: a ida de segunda cala a segunda e o domingo; a volta continua avisando", async () => {
    const id = await pessoa();
    const ida = await monitor(id, "SDU", "CGH", [0, 1]);
    const volta = await monitor(id, "CGH", "SDU", [4, 5]);
    await comprou(id, "2027-03-08T10:00:00Z");
    await ciclo();
    expect(await datasAvisadas(ida)).toEqual([]);
    expect(await datasAvisadas(volta)).toEqual(["2027-03-04", "2027-03-05"]);
  });

  it("“não vou usar” (25/12): não viaja cala até o ônibus; vai de outro jeito volta a avisar", async () => {
    const id = await pessoa();
    const ida = await monitor(id, "SDU", "CGH", [0, 1]);
    await comprou(id, "2027-03-08T10:00:00Z", { airline: "BUS", sem_uso: "nao_viajo" });
    await ciclo();
    expect(await datasAvisadas(ida)).toEqual([]);
    const outra = await pessoa();
    const daOutra = await monitor(outra, "SDU", "CGH", [0, 1]);
    await comprou(outra, "2027-03-08T10:00:00Z", { sem_uso: "outro_jeito" });
    await ciclo();
    expect(await datasAvisadas(daOutra)).toEqual(["2027-03-07", "2027-03-08"]);
  });

  it("linhas 4 e 5: ônibus e passagem cancelada não calam o aviso", async () => {
    const id = await pessoa();
    const ida = await monitor(id, "SDU", "CGH", [0, 1]);
    await comprou(id, "2027-03-08T10:00:00Z", { status: "cancelled" });
    await comprou(id, "2027-03-08T10:00:00Z", { airline: "BUS" });
    await ciclo();
    expect(await datasAvisadas(ida)).toEqual(["2027-03-07", "2027-03-08"]);
  });

  it("linha 6: a busca no Google pula os dois dias da ida comprada e vai para outra data", async () => {
    const id = await pessoa({ google: true });
    await monitor(id, "SDU", "CGH", [0, 1]);
    await comprou(id, `${LONGE.segunda}T10:00:00Z`);
    await ciclo();
    const buscadas = rede
      .para("serpapi.com")
      .map((c) => new URL(c.url).searchParams)
      .filter((q) => q.get("engine") === "google_flights")
      .map((q) => q.get("outbound_date"));
    expect(buscadas).toHaveLength(4);
    expect(buscadas).not.toContain(LONGE.segunda);
    expect(buscadas).not.toContain(LONGE.domingo);
  });
});

describe("sétima entrega, linhas 9 e 10: 'Não viajo' cala o preço do trecho", () => {
  async function moraNoRio(userId: string) {
    const casa = await admin()
      .from("profiles")
      .update({ home_city: "Rio de Janeiro" })
      .eq("id", userId);
    expect(casa.error).toBeNull();
  }
  async function naoViajo(userId: string) {
    await moraNoRio(userId);
    const marca = await admin()
      .from("trechos_sem_viagem")
      .insert({ user_id: userId, de: "Rio de Janeiro", para: "São Paulo", dia: "2027-03-07" });
    expect(marca.error).toBeNull();
  }

  it("a ida marcada não avisa; a volta, e a mesma ida de outra pessoa, continuam", async () => {
    const [ana, bruno] = [await pessoa({ google: true }), await pessoa({ google: true })];
    const ida = await monitor(ana, "SDU", "CGH", [0, 1]);
    const volta = await monitor(ana, "CGH", "SDU", [4, 5]);
    const doBruno = await monitor(bruno, "SDU", "CGH", [0, 1]);
    await monitor(bruno, "CGH", "SDU", [4, 5]);
    await moraNoRio(bruno);
    await naoViajo(ana);
    precoLonge = 900;
    await ciclo();
    precoLonge = 100;
    expect(await datasAvisadas(ida)).toEqual([]);
    // Na rotina, cada sentido abre um ou dois voos por dia: no empate, a data mais próxima antes.
    expect((await datasAvisadas(volta))[0]).toBe("2027-03-04");
    expect((await datasAvisadas(doBruno))[0]).toBe("2027-03-07");
  });

  // Até 26/12 o monitor de datas continuava avisando (sétima entrega, linha 9). Os exemplos 2 e 4
  // de "App mais simples", aprovados pelo dono em 26/12/2026, mudaram isso.
  async function monitorDeDatas(userId: string) {
    const id = await monitor(userId, "SDU", "CGH", [0, 1]);
    const r = await admin()
      .from("price_monitors")
      .update({
        kind: "dates",
        rule: { kind: "dates", ranges: [{ start: "2027-03-08", end: "2027-03-08", ...JANELA }] },
      })
      .eq("id", id);
    expect(r.error).toBeNull();
    return id;
  }

  it("app mais simples, exemplo 4: 'Não viajo' cala também o monitor de datas", async () => {
    const id = await pessoa();
    await monitor(id, "SDU", "CGH", [0, 1]);
    const datas = await monitorDeDatas(id);
    await naoViajo(id);
    await ciclo();
    expect(await datasAvisadas(datas)).toEqual([]);
  });

  it("app mais simples, exemplo 2: comprado o domingo, o monitor de datas cala a segunda", async () => {
    const id = await pessoa();
    await moraNoRio(id);
    await monitor(id, "SDU", "CGH", [0, 1]);
    const datas = await monitorDeDatas(id);
    await comprou(id, "2027-03-07T18:00:00Z");
    await ciclo();
    expect(await datasAvisadas(datas)).toEqual([]);
  });

  it("app mais simples, exemplo 3: comprado o ônibus, o monitor de datas continua", async () => {
    const id = await pessoa();
    await moraNoRio(id);
    // A rotina não acha preço no teto: o aviso só pode vir do monitor de datas.
    const daRotina = await monitor(id, "SDU", "CGH", [0, 1]);
    const teto = await admin()
      .from("price_monitors")
      .update({ target_cents: 100 })
      .eq("id", daRotina);
    expect(teto.error).toBeNull();
    const datas = await monitorDeDatas(id);
    await comprou(id, "2027-03-07T18:00:00Z", { airline: "BUS" });
    await ciclo();
    expect(await datasAvisadas(datas)).toEqual(["2027-03-08"]);
  });
});
