// Último conserto (dono, 28/12/2026): o preço do Google fica 14 dias à vista, a volta de
// feriado usa o que a busca de feriadões viu, e o aviso diz se o Google não confirmou.
import { afterAll, describe, expect, it, vi } from "vitest";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const { precosVistos, rotinaDaPessoa } = await import("@/lib/semanas/repo");
const { pendingPriceEvents } = await import("@/lib/prices/jobs");

// Segunda, 01/03/2027. A volta é na quinta depois das 18h ou na sexta até as 13h.
const AGORA = "2027-03-01T15:00:00Z";
const HOJE = "2027-03-01T10:00:00Z";
const HA_8_DIAS = "2027-02-21T10:00:00Z";
const HA_15_DIAS = "2027-02-14T10:00:00Z";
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
const FERIADAO = {
  kind: "holiday",
  rule: { kind: "holiday", leg: "return", window: { from: "00:00", to: "23:59" } },
  airlines: [],
};

async function pessoa() {
  const p = await novaPessoa("vistos");
  pessoas.push(p);
  const { error } = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id);
  expect(error).toBeNull();
  const volta = await monitor(p.id);
  const ver = async (opcoes?: { paraComprar?: boolean; soRecentes?: boolean }) =>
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

describe("por quanto tempo o preço fica à vista", () => {
  it("o do Google, 14 dias; o da fonte grátis, 3; para comprar, sempre 3", async () => {
    const p = await pessoa();
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 275, { observed_at: HA_8_DIAS });
    await visto(p.id, p.volta, "2027-04-01T20:00", 276, { observed_at: HA_15_DIAS });
    await visto(p.id, p.volta, "2027-04-08T20:00", 277, {
      observed_at: HA_8_DIAS,
      provider: "travelpayouts",
    });
    // Antigo e fora do horário que a rotina tem hoje.
    await visto(p.id, p.volta, "2027-04-15T15:00", 200, { observed_at: HA_8_DIAS });
    await visto(p.id, p.volta, "2027-04-22T20:00", 278, { provider: "travelpayouts" });
    expect(await p.ver()).toEqual([`${QUINTA} 20:00 275`, "2027-04-22 20:00 278"]);
    expect(await p.ver({ paraComprar: true })).toEqual(["2027-04-22 20:00 278"]);
    expect(await p.ver({ soRecentes: true })).toEqual(["2027-04-22 20:00 278"]);
  });

  it("a checagem mais nova da data vale mais que a antiga do Google", async () => {
    const p = await pessoa();
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 200, { observed_at: HA_8_DIAS });
    await visto(p.id, p.volta, `${QUINTA}T21:00`, 320, { provider: "travelpayouts" });
    expect(await p.ver()).toEqual([`${QUINTA} 21:00 320`]);
  });
});

describe("a busca de feriadões ajuda a rotina", () => {
  it("a sexta que só ela viu aparece, com o monitor (e o teto) da rotina", async () => {
    const p = await pessoa();
    const feriadao = await monitor(p.id, FERIADAO);
    await visto(p.id, p.volta, `${QUINTA}T20:00`, 1017);
    // A quinta da rotina já tem preço de hoje: o do feriadão não entra.
    await visto(p.id, feriadao, `${QUINTA}T19:00`, 900);
    // Na sexta, o mais barato que cabe: horário, companhia e voo direto da rotina.
    await visto(p.id, feriadao, `${SEXTA}T15:00`, 200);
    await visto(p.id, feriadao, `${SEXTA}T08:00`, 210, { airline: "AD" });
    await visto(p.id, feriadao, `${SEXTA}T09:00`, 220, { transfers: 1 });
    await visto(p.id, feriadao, `${SEXTA}T10:00`, 278);
    const esperado = [`${QUINTA} 20:00 1017`, `${SEXTA} 10:00 278`];
    expect(await p.ver()).toEqual(esperado);
    expect(await p.ver({ paraComprar: true })).toEqual(esperado);
    expect(await p.ver({ soRecentes: true })).toEqual([`${QUINTA} 20:00 1017`]);
    const precos = await precosVistos(
      admin(),
      p.id,
      await rotinaDaPessoa(admin(), p.id),
      AGORA,
      "2027-04-30",
    );
    expect(precos.map((x) => x.monitorId)).toEqual([p.volta, p.volta]);
  });

  it("não entram a de outra pessoa, a pausada nem a de outra rota", async () => {
    const [p, outra] = [await pessoa(), await pessoa()];
    const feriadoes: [string, string][] = [
      [outra.id, await monitor(outra.id, FERIADAO)],
      [p.id, await monitor(p.id, { ...FERIADAO, active: false })],
      [p.id, await monitor(p.id, { ...FERIADAO, origin: "GRU", destination: "GIG" })],
    ];
    for (const [dono, m] of feriadoes) await visto(dono, m, `${SEXTA}T10:00`, 278);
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
