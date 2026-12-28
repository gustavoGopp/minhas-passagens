// Na rotina, só o preço que o Google mostrou (dono, 28/12/2026). Fora dela, o aviso diz se o
// Google não confirmou.
import { afterAll, describe, expect, it, vi } from "vitest";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const { precosVistos } = await import("@/lib/semanas/precos");
const { rotinaDaPessoa } = await import("@/lib/semanas/repo");
const { pendingPriceEvents } = await import("@/lib/prices/jobs");

// Segunda, 01/03/2027. A volta é na quinta depois das 18h ou na sexta até as 13h.
const AGORA = "2027-03-01T15:00:00Z";
const HOJE = "2027-03-01T10:00:00Z";
const HA_8_DIAS = "2027-02-21T10:00:00Z";
const [QUINTA, SEXTA] = ["2027-03-25", "2027-03-26"];

const pessoas: PessoaTeste[] = [];
afterAll(async () => {
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function monitor(userId: string, over: object = {}) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: userId,
      kind: "weekly",
      origin: "CGH",
      destination: "SDU",
      rule: {
        kind: "weekly",
        slots: [
          { weekday: 4, from: "18:00", to: "23:59" },
          { weekday: 5, from: "00:00", to: "13:00" },
        ],
      },
      target_cents: 25000,
      airlines: ["LA", "G3"],
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
      ...over,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function pessoa() {
  const p = await novaPessoa("vistos");
  pessoas.push(p);
  const { error } = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id);
  expect(error).toBeNull();
  const volta = await monitor(p.id);
  const ver = async (opcoes?: { paraComprar?: boolean }) =>
    (
      await precosVistos(
        admin(),
        p.id,
        await rotinaDaPessoa(admin(), p.id),
        AGORA,
        "2027-04-30",
        opcoes,
      )
    )
      .map((x) => `${x.date} ${x.time} ${x.cents / 100}`)
      .sort();
  return { id: p.id, volta, ver };
}

async function visto(
  userId: string,
  monitor_id: string,
  local: string,
  reais: number,
  over: object = {},
) {
  const { error } = await admin()
    .from("price_observations")
    .insert({
      user_id: userId,
      monitor_id,
      flight_date: local.slice(0, 10),
      departs_local: local,
      airline: "LA",
      flight_number: "3000",
      price_cents: reais * 100,
      provider: "serpapi",
      transfers: 0,
      observed_at: HOJE,
      ...over,
    });
  expect(error).toBeNull();
}

/** O preço que o calendário da manhã deu para a data, nos horários da volta. */
async function daManha(userId: string, flight_date: string, reais: number, over: object = {}) {
  const { em = HOJE, filtro = "18,23|G3,LA|direto", ...linha } = over as Record<string, string>;
  const { error } = await admin()
    .from("google_do_dia")
    .insert({
      user_id: userId,
      origin: "CGH",
      destination: "SDU",
      flight_date,
      visto_em: em.slice(0, 10),
      no_horario: { centavos: reais * 100, em, filtro },
      ...linha,
    });
  expect(error).toBeNull();
}

describe("o preço da rotina é o do Google (dono, 28/12/2026)", () => {
  it("a fonte grátis não aparece; o do Google vale 3 dias", async () => {
    const p = await pessoa();
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 242, { provider: "travelpayouts" });
    expect(await p.ver()).toEqual([]);
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 304);
    await visto(p.id, p.volta, `${SEXTA}T08:00`, 250, { observed_at: HA_8_DIAS });
    expect(await p.ver()).toEqual([`${QUINTA} 20:00 304`]);
  });

  it("vale o mais novo da data; no mesmo dia, o voo aberto vence o calendário", async () => {
    const p = await pessoa();
    // Só o calendário: há preço, e ainda não há voo.
    await daManha(p.id, SEXTA, 280, { filtro: "0,12|G3,LA|direto" });
    // Voo aberto há dois dias, calendário de hoje.
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 304, { observed_at: "2027-02-27T10:00:00Z" });
    await daManha(p.id, QUINTA, 290);
    expect(await p.ver()).toEqual([`${QUINTA} null 290`, `${SEXTA} null 280`]);
    expect(await p.ver({ paraComprar: true })).toHaveLength(2);
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 295);
    expect(await p.ver()).toContain(`${QUINTA} 20:00 295`);
  });

  it("não vale: pedido com outros horários, ou voos já abertos sem nenhum que sirva", async () => {
    const p = await pessoa();
    await daManha(p.id, QUINTA, 200, { filtro: "0,23||direto" });
    await daManha(p.id, SEXTA, 200, { filtro: "0,12|G3,LA|direto", voos: [] as never });
    await daManha(p.id, "2027-04-01", 200, { em: HA_8_DIAS });
    expect(await p.ver()).toEqual([]);
  });
});

describe("o aviso de preço diz se o Google confirmou", () => {
  it("pela fonte do preço gravado junto; sem ele, não diz nada", async () => {
    const p = await pessoa();
    const casos = [
      { dia: QUINTA, provider: "travelpayouts" },
      { dia: SEXTA, provider: "serpapi" },
      { dia: "2027-04-01", provider: null },
    ];
    for (const { dia, provider } of casos) {
      if (provider) await visto(p.id, p.volta, `${dia}T20:00`, 240, { provider });
      const { error } = await admin()
        .from("price_alerts")
        .insert({
          user_id: p.id,
          monitor_id: p.volta,
          flight_date: dia,
          departs_local: `${dia}T20:00`,
          airline: "LA",
          price_cents: 24000,
          signals: ["at_target"],
          created_at: HOJE,
        });
      expect(error).toBeNull();
    }
    const eventos = await pendingPriceEvents(admin(), AGORA, () => "America/Sao_Paulo");
    const linhas = eventos.find((e) => e.userId === p.id)!.event.body.split("\n");
    expect(linhas.map((l) => l.includes("não confirmado no Google"))).toEqual([true, false, false]);
  });
});
