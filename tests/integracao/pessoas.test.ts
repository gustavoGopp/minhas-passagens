// Os exemplos da aba Pessoas que dependem do ciclo inteiro do agendador (14 aprovados pelo dono
// em 27/12/2026: https://claude.ai/artifact/GhjccY2GkCiY92XJCfF3cs). As contas puras estão em
// src/lib/pessoas.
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
const { enviarPush } = vi.hoisted(() => ({
  enviarPush: vi.fn(async (_sub: { endpoint: string }, _corpo: string) => ({ statusCode: 201 })),
}));
vi.mock("web-push", () => ({ default: { sendNotification: enviarPush } }));

const { runTick } = await import("@/lib/jobs/tick");
const { setConfig } = await import("@/lib/notify/config");
const { saveIntegration } = await import("@/lib/integrations/repo");
const { listMonitors } = await import("@/lib/prices/repo");
const { salvarRotina } = await import("@/lib/rotina/repo");
const { rotinaNaTela } = await import("@/lib/rotina/rotina");

// Segunda-feira, meio-dia em São Paulo.
const AGORA = "2027-03-01T15:00:00Z";
const JANELA = { from: "00:00", to: "23:59" };
const CASA = "Rio de Janeiro";

/** O preço de cada rota, nas duas fontes; o padrão cabe no teto. */
const precoDe = new Map<string, number>();
function tpFalso(url: URL) {
  const [origin, destination] = ["origin", "destination"].map((k) => url.searchParams.get(k));
  const data = url.searchParams.get("departure_at");
  const voo = {
    origin,
    destination,
    price: precoDe.get(`${origin}>${destination}`) ?? 199,
    airline: "G3",
    flight_number: "1000",
    departure_at: `${data}T13:00:00-03:00`,
    transfers: 0,
    duration_to: 65,
  };
  return json({ success: true, currency: "brl", data: [voo] });
}
function serpapiFalsa(url: URL) {
  if (url.pathname === "/account.json") return json({ total_searches_left: 250 });
  const q = (k: string) => url.searchParams.get(k) ?? "";
  // Na rotina, só a semana que vem cabe no teto.
  const preco = (d: string) =>
    d < "2027-03-09" ? (precoDe.get(`${q("departure_id")}>${q("arrival_id")}`) ?? 199) : 900;
  const data = q("outbound_date");
  if (q("engine") !== "google_flights_calendar")
    return json({
      best_flights: [
        {
          flights: [
            {
              departure_airport: { id: q("departure_id"), time: `${data} 13:00` },
              arrival_airport: { id: q("arrival_id"), time: `${data} 14:05` },
              flight_number: "G3 1000",
            },
          ],
          total_duration: 65,
          price: preco(data),
        },
      ],
    });
  const prices = [];
  const fim = url.searchParams.get("date_range_end") ?? "";
  for (let d = url.searchParams.get("date_range_start") ?? ""; d <= fim; d = addDays(d, 1))
    prices.push({ outbound_date: d, price: preco(d) });
  return json({ search_parameters: { currency: "BRL" }, prices });
}

const pessoas: PessoaTeste[] = [];
beforeAll(async () => {
  await setConfig({ vapid_public_key: "publica", vapid_private_key: "privada" });
  instalarRedeFalsa({ "api.travelpayouts.com": tpFalso, "serpapi.com": serpapiFalsa });
});
beforeEach(() => {
  rede.chamadas = [];
  precoDe.clear();
  enviarPush.mockClear();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await admin().from("app_config").delete().in("key", ["vapid_public_key", "vapid_private_key"]);
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

const certo = async (r: PromiseLike<{ error: unknown }>) => expect((await r).error).toBeNull();

/** Mora no Rio, com o celular ligado e a chave do Google, de onde vem o preço da rotina. */
async function dono() {
  const p = await novaPessoa("pessoas");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "travelpayouts", "token-tp-ficticio", true);
  await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${p.id}`;
  await certo(
    admin().from("profiles").update({ notify_push: true, home_city: CASA }).eq("id", p.id),
  );
  await certo(
    admin()
      .from("push_subscriptions")
      .insert({ user_id: p.id, endpoint, p256dh: "chave", auth: "segredo" }),
  );
  const todas = () =>
    enviarPush.mock.calls
      .filter(([sub]) => sub.endpoint === endpoint)
      .map(([, corpo]) => JSON.parse(corpo) as { title: string; body: string; url: string });
  return {
    id: p.id,
    todas,
    /** Sem o aviso de 7 dias da rotina dele, que só é assunto do exemplo 9. */
    mensagens: () => todas().filter((m) => !m.title.startsWith("Falta a")),
  };
}

async function gravar(linha: object) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      horizon_weeks: 1,
      target_cents: 25000,
      margin_cents: 0,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: AGORA,
      ...linha,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}
const semanal = (user_id: string, rota: string, dias: number[], over: object = {}) => {
  const [origin, destination] = rota.split(">");
  const slots = dias.map((weekday) => ({ weekday, ...JANELA }));
  const rule = { kind: "weekly", slots };
  return gravar({ user_id, kind: "weekly", origin, destination, rule, ...over });
};
/** Uma busca de datas; com `para`, de outra pessoa. */
const busca = (
  user_id: string,
  para: string | null,
  rota: string,
  dia: string,
  over: object = {},
) => {
  const [origin, destination] = rota.split(">");
  const rule = { kind: "dates", ranges: [{ start: dia, end: dia, ...JANELA }] };
  return gravar({
    user_id,
    para,
    kind: "dates",
    origin,
    destination,
    rule,
    horizon_weeks: 52,
    ...over,
  });
};
async function comprou(user_id: string, departs_at: string) {
  const b = await admin()
    .from("bookings")
    .insert({ user_id, locator: "TESTE1", airline: "G3", status: "active" })
    .select("id")
    .single();
  expect(b.error).toBeNull();
  await certo(
    admin().from("flights").insert({
      booking_id: b.data!.id,
      user_id,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at,
      checkin_done: true,
    }),
  );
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
const ciclo = (now = AGORA) => runTick({ now, recordTick: false });
/** O aviso do que uma checagem achou sai no ciclo seguinte. */
const ciclos = async () => {
  await ciclo();
  await ciclo(depois(10));
};
const depois = (min: number) => new Date(Date.parse(AGORA) + min * 60_000).toISOString();

describe("avisos de preço para outras pessoas", () => {
  it("exemplos 4 e 5: dentro do teto avisa pelo nome; acima, não avisa e guarda o preço", async () => {
    const d = await dono();
    precoDe.set("SDU>SSA", 230).set("SSA>SDU", 270);
    await busca(d.id, "Mãe", "SDU>SSA", "2027-04-10");
    const volta = await busca(d.id, "Mãe", "SSA>SDU", "2027-04-15");
    await ciclos();
    const [msg, ...outras] = d.mensagens();
    expect(outras).toEqual([]);
    expect(msg.title).toMatch(/^Mãe: Rio → Salvador por R\$\s230$/);
    expect(await datasAvisadas(volta)).toEqual([]);
    const vistos = await admin()
      .from("price_observations")
      .select("price_cents")
      .eq("monitor_id", volta);
    expect(vistos.data).toEqual([{ price_cents: 27000 }]);
  });

  it("exemplo 6: a mensagem de quem usa o app, e uma só com os outros", async () => {
    const d = await dono();
    await semanal(d.id, "SDU>CGH", [0, 1]);
    await busca(d.id, "Mãe", "SDU>SSA", "2027-04-10");
    await busca(d.id, "Pedro", "CGH>SDU", "2027-04-11");
    await ciclos();
    const titulos = d.mensagens().map((m) => m.title);
    expect(titulos).toHaveLength(2);
    expect(titulos.filter((t) => t.startsWith("Preço SDU → CGH"))).toHaveLength(1);
    expect(titulos.filter((t) => /^2 preços para (Mãe e Pedro|Pedro e Mãe)/.test(t))).toHaveLength(
      1,
    );
    const minha = d.mensagens().find((m) => m.title.startsWith("Preço"))!;
    expect(minha.body).not.toMatch(/Mãe|Pedro/);
  });

  it("a busca de outra pessoa que checa logo não segura a mensagem de quem usa o app", async () => {
    const d = await dono();
    await semanal(d.id, "SDU>CGH", [0, 1]);
    await busca(d.id, "Mãe", "SDU>SSA", "2027-04-10", { next_check_at: depois(35) });
    await ciclos();
    expect(d.mensagens().map((m) => m.title.slice(0, 5))).toEqual(["Preço"]);
  });

  it("exemplo 7: semana comprada e “Não viajo” não calam a busca dela", async () => {
    const d = await dono();
    const minha = await semanal(d.id, "SDU>CGH", [0, 1]);
    await semanal(d.id, "CGH>SDU", [4, 5]);
    const comprada = await busca(d.id, "Mãe", "SDU>CGH", "2027-03-08");
    const marcada = await busca(d.id, "Mãe", "CGH>SDU", "2027-03-05");
    await comprou(d.id, "2027-03-08T10:00:00Z");
    await certo(
      admin()
        .from("trechos_sem_viagem")
        .insert({ user_id: d.id, de: "São Paulo", para: CASA, dia: "2027-03-04" }),
    );
    await ciclo();
    expect(await datasAvisadas(minha)).toEqual([]);
    expect(await datasAvisadas(comprada)).toEqual(["2027-03-08"]);
    expect(await datasAvisadas(marcada)).toEqual(["2027-03-05"]);
  });

  it("exemplo 8: o mesmo voo serve aos dois, e os dois avisam, em qualquer ordem", async () => {
    for (const antes of ["dona", "mae"]) {
      const d = await dono();
      const [cedo, tarde] = [depois(-10), AGORA];
      const meu = await semanal(d.id, "SDU>CGH", [1], {
        next_check_at: antes === "dona" ? cedo : tarde,
      });
      const dela = await busca(d.id, "Mãe", "SDU>CGH", "2027-03-08", {
        next_check_at: antes === "dona" ? tarde : cedo,
      });
      await ciclos();
      expect(await datasAvisadas(meu)).toEqual(["2027-03-08"]);
      expect(await datasAvisadas(dela)).toEqual(["2027-03-08"]);
      expect(d.mensagens()).toHaveLength(2);
    }
  });

  it("“no alvo” dela não apaga o aviso “perto do alvo” dele na fila", async () => {
    const d = await dono();
    const meu = await semanal(d.id, "SDU>CGH", [1], {
      target_cents: 19000,
      margin_cents: 1000,
      next_check_at: depois(-10),
    });
    await busca(d.id, "Mãe", "SDU>CGH", "2027-03-08");
    await ciclo();
    expect(await datasAvisadas(meu)).toEqual(["2027-03-08"]);
  });

  it("exemplo 11: comprada antes de o aviso sair, ele não sai", async () => {
    const d = await dono();
    const id = await busca(d.id, "Mãe", "SDU>SSA", "2027-04-10", { active: false });
    await certo(admin().from("price_monitors").update({ comprada_em: AGORA }).eq("id", id));
    await certo(
      admin()
        .from("price_alerts")
        .insert({
          user_id: d.id,
          monitor_id: id,
          flight_date: "2027-04-10",
          departs_local: "2027-04-10T13:00",
          airline: "G3",
          price_cents: 19900,
          signals: ["at_target"],
          created_at: AGORA,
        }),
    );
    await ciclo();
    expect(d.mensagens()).toEqual([]);
  });
});

describe("a rotina de quem usa o app não muda", () => {
  it("exemplo 10: salvar a rotina não desliga nem encurta a busca da mesma rota", async () => {
    const d = await dono();
    await semanal(d.id, "SDU>CGH", [0, 1]);
    await semanal(d.id, "CGH>SDU", [4, 5]);
    const dela = await busca(d.id, "Mãe", "SDU>CGH", "2027-03-08");
    const minha = await busca(d.id, null, "SDU>CGH", "2027-03-08");
    const monitores = await listMonitors(d.id);
    expect(monitores.map((m) => m.id)).not.toContain(dela);
    await salvarRotina(d.id, {
      rotina: { ...rotinaNaTela(monitores, CASA)!.rotina, teto_cents: 23000 },
      homeCity: CASA,
      timeZone: "America/Sao_Paulo",
      today: "2027-03-01",
    });
    const { data } = await admin()
      .from("price_monitors")
      .select("id, active, target_cents")
      .in("id", [dela, minha]);
    const depoisDe = new Map(data!.map((m) => [m.id, m]));
    expect(depoisDe.get(dela)).toMatchObject({ active: true, target_cents: 25000 });
    expect(depoisDe.get(minha)).toMatchObject({ active: false });
  });

  it("exemplo 9: o app cobra a rotina dele e nunca a passagem dela, nem no domingo", async () => {
    const d = await dono();
    precoDe.set("SDU>SSA", 900).set("SDU>CGH", 900).set("CGH>SDU", 900);
    await semanal(d.id, "SDU>CGH", [0, 1]);
    await semanal(d.id, "CGH>SDU", [4, 5]);
    await busca(d.id, "Mãe", "SDU>SSA", "2027-03-08");
    await busca(d.id, "Mãe", "SDU>SSA", "2027-03-14");
    await ciclos();
    await ciclo("2027-03-07T12:00:00Z");
    const titulos = d.todas().map((m) => m.title);
    // A cobrança e o resumo saíram, então dava para ela aparecer neles.
    const cobranca = /^Faltam? a (ida|volta)/;
    expect(titulos.filter((t) => cobranca.test(t))).not.toEqual([]);
    expect(titulos.filter((t) => !cobranca.test(t))).not.toEqual([]);
    expect(JSON.stringify(d.todas())).not.toMatch(/Mãe|Salvador|SSA/);
  });

  it("teto baixado com o aviso na fila: o preço que ficou acima não sai", async () => {
    const d = await dono();
    const id = await busca(d.id, "Mãe", "SDU>SSA", "2027-04-10");
    await ciclo();
    expect(await datasAvisadas(id)).toEqual(["2027-04-10"]);
    await certo(admin().from("price_monitors").update({ target_cents: 15000 }).eq("id", id));
    await ciclo(depois(10));
    expect(d.todas()).toEqual([]);
  });

  it("exemplo 13: nenhuma busca do Google sai para outra pessoa, nem divide as da rotina", async () => {
    const buscadas = () =>
      rede
        .para("serpapi.com")
        .map((c) => new URL(c.url).searchParams)
        .filter((q) => q.get("engine"))
        .map((q) => `${q.get("engine")} ${q.get("arrival_id")} ${q.get("outbound_date")}`)
        .sort();
    const rodada = async (comMae: boolean) => {
      rede.chamadas = [];
      const d = await dono();
      await semanal(d.id, "SDU>CGH", [0, 1]);
      if (comMae) await busca(d.id, "Mãe", "SDU>SSA", "2027-05-10");
      await ciclo();
      return buscadas();
    };
    const sozinho = await rodada(false);
    expect(sozinho).toEqual([
      "google_flights CGH 2027-03-07",
      "google_flights CGH 2027-03-08",
      "google_flights_calendar CGH null",
    ]);
    expect(await rodada(true)).toEqual(sozinho);
  });

  it("o banco recusa busca de toda semana para outra pessoa, e nome vazio", async () => {
    const d = await dono();
    const rule = { kind: "weekly", slots: [{ weekday: 1, ...JANELA }] };
    const base = { user_id: d.id, origin: "SDU", destination: "CGH", target_cents: 1, rule };
    const semana = await admin()
      .from("price_monitors")
      .insert({ ...base, kind: "weekly", para: "Mãe" });
    expect(semana.error?.message).toMatch(/price_monitors_para_check/);
    const vazio = await admin()
      .from("price_monitors")
      .insert({ ...base, kind: "dates", para: "  " });
    expect(vazio.error?.message).toMatch(/price_monitors_para_check/);
  });
});
