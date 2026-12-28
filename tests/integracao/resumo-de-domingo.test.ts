// Tabela 3 da segunda entrega: o resumo de domingo sai uma vez, pelos canais de sempre, com
// os voos, o check-in e o que falta comprar. O texto está em src/lib/semanas/resumo.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const { runTick } = await import("@/lib/jobs/tick");

// Domingo, 07/03/2027, em Brasília.
const AS_8H55 = "2027-03-07T11:55:00Z";
const AS_9H = "2027-03-07T12:00:00Z";
const AS_9H05 = "2027-03-07T12:05:00Z";
const AS_11H = "2027-03-07T14:00:00Z";
const SEGUNDA = "2027-03-08T14:00:00Z";
const JANELA = { from: "00:00", to: "23:59" };

const pessoas: PessoaTeste[] = [];
let chat = 9700;
const telegram = { fora: false };

beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () =>
      telegram.fora ? json({ ok: false }, 500) : json({ ok: true, result: { message_id: 1 } }),
  }),
);
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function pessoa() {
  const p = await novaPessoa("resumo");
  pessoas.push(p);
  const db = admin();
  const meuChat = chat++;
  for (const r of [
    await db
      .from("profiles")
      .update({ notify_telegram: true, home_city: "Rio de Janeiro" })
      .eq("id", p.id),
    await db.from("telegram_links").insert({ user_id: p.id, chat_id: meuChat, linked_at: AS_9H }),
  ])
    expect(r.error).toBeNull();
  const resumos = () =>
    rede
      .para("api.telegram.org")
      .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
      .filter((c) => c.chat_id === meuChat && c.text.startsWith("Sua semana"))
      .map((c) => c.text);
  return { id: p.id, resumos };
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
      target_cents: 25000,
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}
async function voo(userId: string, departs_at: string, status = "active") {
  const b = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator: "TESTE1", airline: "G3", status })
    .select("id")
    .single();
  const f = await admin().from("flights").insert({
    booking_id: b.data!.id,
    user_id: userId,
    airline: "G3",
    origin: "SDU",
    destination: "CGH",
    departs_at,
  });
  expect(f.error).toBeNull();
}
async function preco(
  userId: string,
  monitorId: string,
  cents: number,
  observed_at: string,
  transfers = 0,
) {
  const { error } = await admin().from("price_observations").insert({
    monitor_id: monitorId,
    user_id: userId,
    flight_date: "2027-03-11",
    departs_local: "2027-03-11T20:10",
    airline: "G3",
    price_cents: cents,
    provider: "travelpayouts",
    transfers,
    observed_at,
  });
  expect(error).toBeNull();
}
const ciclo = (now: string) => runTick({ now, recordTick: false });

describe("resumo de domingo", () => {
  it("linhas 1 e 8: sai às 9h, uma vez só, com o voo e o trecho que falta pelo preço da última checagem", async () => {
    const p = await pessoa();
    await monitor(p.id, "SDU", "CGH", [0, 1]);
    const volta = await monitor(p.id, "CGH", "SDU", [4, 5]);
    await voo(p.id, "2027-03-08T10:00:00Z");
    // O de R$ 150 é de antes de ontem: vale o de hoje, mesmo mais caro.
    await preco(p.id, volta, 15000, "2027-03-05T12:00:00Z");
    await preco(p.id, volta, 26000, "2027-03-07T10:00:00Z");
    await preco(p.id, volta, 24000, "2027-03-07T10:00:00Z");

    await ciclo(AS_8H55);
    expect(p.resumos()).toEqual([]);
    await ciclo(AS_9H);
    await ciclo(AS_9H05);
    expect(p.resumos()).toHaveLength(1);
    const [texto] = p.resumos();
    expect(texto).toContain("Sua semana: 1 viagem, faltam 7 trechos");
    expect(texto).toContain("Ida: seg 08/03 às 07:00, SDU → CGH, Gol. Check-in aberto.");
    expect(texto).toMatch(
      /Compras da semana\nVolta: R\$\s240, qui 11\/03 às 20:10, Gol, não confirmado no Google\./,
    );
    expect(texto).toContain("/app/viagens");
  });

  it("compras da semana: o teto vem do monitor da pessoa, e voo com conexão não é sugerido", async () => {
    const [ana, bruno] = [await pessoa(), await pessoa()];
    for (const [p, target_cents] of [
      [ana, 25000],
      [bruno, 20000],
    ] as const) {
      const m = await monitor(p.id, "CGH", "SDU", [4, 5]);
      const r = await admin()
        .from("price_monitors")
        .update({ target_cents, last_checked_at: AS_8H55 })
        .eq("id", m);
      expect(r.error).toBeNull();
      await preco(p.id, m, 24000, AS_8H55);
      await preco(p.id, m, 15000, AS_8H55, 1);
    }
    await ciclo(AS_9H);
    expect(ana.resumos()[0]).toMatch(/Compras da semana\nVolta: R\$\s240, qui 11\/03/);
    expect(bruno.resumos()[0]).toContain("Hoje, nada para comprar.");
    expect(bruno.resumos()[0]).toMatch(
      /O mais perto do teto: volta qui 11\/03 às 20:10, R\$\s240,/,
    );
  });

  /** A volta com um preço bom, já checada hoje. */
  async function comVolta(over: object = {}) {
    const p = await pessoa();
    const m = await monitor(p.id, "CGH", "SDU", [4, 5]);
    const r = await admin()
      .from("price_monitors")
      .update({ last_checked_at: AS_8H55, ...over })
      .eq("id", m);
    expect(r.error).toBeNull();
    return { ...p, m };
  }
  const observacao = (p: { id: string; m: string }, over: object = {}) => ({
    monitor_id: p.m,
    user_id: p.id,
    flight_date: "2027-03-11",
    departs_local: "2027-03-11T20:10",
    airline: "G3",
    price_cents: 24000,
    provider: "travelpayouts",
    observed_at: AS_8H55,
    ...over,
  });

  it("compras da semana: preço da rota ou do horário que o monitor tinha antes não é sugerido", async () => {
    const slots = [4, 5].map((weekday) => ({ weekday, from: "18:00", to: "21:00" }));
    const p = await comVolta({ rule: { kind: "weekly", slots } });
    const r = await admin()
      .from("price_observations")
      .insert([
        observacao(p, { origin: "GRU", destination: "GIG", price_cents: 15000 }),
        observacao(p, { departs_local: "2027-03-11T23:30", price_cents: 16000 }),
        observacao(p, { origin: "CGH", destination: "SDU" }),
      ]);
    expect(r.error).toBeNull();
    await ciclo(AS_9H);
    expect(p.resumos()[0]).toMatch(/Compras da semana\nVolta: R\$\s240, qui 11\/03 às 20:10/);
  });

  it("compras da semana: se metade da última busca falhou, não diz 'nada para comprar'", async () => {
    const p = await comVolta();
    const checagem = { monitor_id: p.m, user_id: p.id, provider: "travelpayouts", requests: 20 };
    const r = await admin()
      .from("price_checks")
      .insert([
        { ...checagem, checked_at: "2027-03-06T12:00:00Z", failed: 0 },
        { ...checagem, checked_at: AS_8H55, failed: 10 },
      ]);
    expect(r.error).toBeNull();
    await ciclo(AS_9H);
    expect(p.resumos()[0]).toContain("Hoje não consegui ver os preços da volta.");
    expect(p.resumos()[0]).not.toContain("nada para comprar");
  });

  it("compras da semana: com mais de mil preços guardados, o bom não se perde", async () => {
    const p = await comVolta();
    const caros = Array.from({ length: 1100 }, () => observacao(p, { price_cents: 90000 }));
    const bom = observacao(p, {
      flight_date: "2027-03-18",
      departs_local: "2027-03-18T19:05",
      observed_at: "2027-03-07T10:00:00Z",
    });
    const r = await admin()
      .from("price_observations")
      .insert([...caros, bom]);
    expect(r.error).toBeNull();
    await ciclo(AS_9H);
    expect(p.resumos()[0]).toMatch(/Volta: R\$\s240, qui 18\/03 às 19:05/);
  });

  it("linhas 2 e 3: se o app voltou às 11h, sai às 11h; se só voltou na segunda, não sai", async () => {
    const p = await pessoa();
    await monitor(p.id, "SDU", "CGH", [0, 1]);
    telegram.fora = true;
    await ciclo(AS_9H);
    telegram.fora = false;
    await ciclo(AS_11H);
    expect(p.resumos()).toHaveLength(2); // a tentativa que falhou e a que chegou
    // Quem não recebeu nada no domingo inteiro também não recebe na segunda.
    const q = await pessoa();
    await monitor(q.id, "SDU", "CGH", [0, 1]);
    await ciclo(SEGUNDA);
    expect(q.resumos()).toEqual([]);
  });

  it("no horário de silêncio o resumo espera; quando ele acaba, sai", async () => {
    const p = await pessoa();
    await monitor(p.id, "SDU", "CGH", [0, 1]);
    const r = await admin()
      .from("profiles")
      .update({ quiet_hours_start: "22:00", quiet_hours_end: "10:00" })
      .eq("id", p.id);
    expect(r.error).toBeNull();
    await ciclo(AS_9H);
    expect(p.resumos()).toEqual([]);
    await ciclo(AS_11H);
    expect(p.resumos()).toHaveLength(1);
  });

  it("linha 4: sem voo e sem rotina, não sai nada; passagem cancelada não conta", async () => {
    const p = await pessoa();
    await voo(p.id, "2027-03-08T10:00:00Z", "cancelled");
    await ciclo(AS_9H);
    expect(p.resumos()).toEqual([]);
  });

  it("semana de Carnaval não é cobrada; quem escondeu os feriados dela é cobrado, só ele", async () => {
    const [ana, bruno] = [await pessoa(), await pessoa()];
    for (const p of [ana, bruno]) {
      await monitor(p.id, "SDU", "CGH", [0, 1]);
      await monitor(p.id, "CGH", "SDU", [4, 5]);
    }
    const r = await admin()
      .from("holiday_overrides")
      .insert(
        ["2027-02-08", "2027-02-09", "2027-02-10"].map((date) => ({
          user_id: bruno.id,
          action: "hide",
          date,
        })),
      );
    expect(r.error).toBeNull();
    // Domingo de Carnaval, 9h em Brasília.
    await ciclo("2027-02-07T12:00:00Z");
    expect(ana.resumos()[0]).toContain("faltam 6 trechos");
    expect(ana.resumos()[0]).not.toContain("Ida de 07 ou 08/02");
    expect(bruno.resumos()[0]).toContain("faltam 8 trechos");
    expect(bruno.resumos()[0]).toContain("Ida de 07 ou 08/02");
  });

  it("'Não viajo' sai do resumo de quem marcou, e só dele", async () => {
    const [ana, bruno] = [await pessoa(), await pessoa()];
    for (const p of [ana, bruno]) {
      await monitor(p.id, "SDU", "CGH", [0, 1]);
      await monitor(p.id, "CGH", "SDU", [4, 5]);
    }
    const r = await admin()
      .from("trechos_sem_viagem")
      .insert([
        { user_id: ana.id, de: "Rio de Janeiro", para: "São Paulo", dia: "2027-03-14" },
        { user_id: ana.id, de: "São Paulo", para: "Rio de Janeiro", dia: "2027-03-18" },
      ]);
    expect(r.error).toBeNull();
    await ciclo(AS_9H);
    expect(ana.resumos()[0]).toContain("faltam 6 trechos");
    expect(ana.resumos()[0]).not.toContain("14 ou 15/03");
    expect(bruno.resumos()[0]).toContain("faltam 8 trechos");
  });

  it("os voos e os preços de uma pessoa não aparecem no resumo de outra", async () => {
    const ana = await pessoa();
    const bruno = await pessoa();
    await monitor(ana.id, "SDU", "CGH", [0, 1]);
    const doBruno = await monitor(bruno.id, "CGH", "SDU", [4, 5]);
    await voo(bruno.id, "2027-03-08T10:00:00Z");
    await preco(bruno.id, doBruno, 24000, AS_8H55);
    await ciclo(AS_9H);
    expect(ana.resumos()[0]).toContain("nenhuma viagem");
    expect(ana.resumos()[0]).not.toContain("R$");
  });
});
