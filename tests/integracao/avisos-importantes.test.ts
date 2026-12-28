// Os exemplos aprovados pelo dono em 26/12/2026 que dependem do ciclo inteiro do agendador
// (https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss): um canal só, uma mensagem de preço por
// manhã, o aviso de 7 dias e o que espera o domingo. As contas puras estão em src/lib.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
const { enviarPush } = vi.hoisted(() => ({
  enviarPush: vi.fn(async (_sub: { endpoint: string }, _corpo: string) => ({ statusCode: 201 })),
}));
vi.mock("web-push", () => ({ default: { sendNotification: enviarPush } }));

const { runTick } = await import("@/lib/jobs/tick");
const { enviarTeste } = await import("@/lib/notify/acoes");
const { emptyDraft } = await import("@/lib/trips/draft");
const { setConfig } = await import("@/lib/notify/config");

const depois = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const ciclo = (now: string) => runTick({ now, recordTick: false });
const certo = async (r: PromiseLike<{ error: unknown }>) => expect((await r).error).toBeNull();

const pessoas: PessoaTeste[] = [];
beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", "chave-ficticia");
  await setConfig({ vapid_public_key: "publica", vapid_private_key: "privada" });
  instalarRedeFalsa({ "api.resend.com": () => json({ id: "email-ficticio" }) });
});
beforeEach(() => {
  enviarPush.mockReset().mockResolvedValue({ statusCode: 201 });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin().from("app_config").delete().in("key", ["vapid_public_key", "vapid_private_key"]);
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

interface NoCelular {
  title: string;
  body: string;
  url: string;
  botoes: { rotulo: string; href: string }[];
}

/** Mora no Rio, com celular e e-mail ligados. */
async function pessoa(prefixo: string) {
  const p = await novaPessoa(`imp-${prefixo}`);
  pessoas.push(p);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${p.id}`;
  await certo(
    admin()
      .from("profiles")
      .update({ notify_push: true, notify_email: true, home_city: "Rio de Janeiro" })
      .eq("id", p.id),
  );
  await certo(
    admin()
      .from("push_subscriptions")
      .insert({ user_id: p.id, endpoint, p256dh: "chave", auth: "segredo" }),
  );
  const { data } = await admin().from("profiles").select("email").eq("id", p.id).single();
  return {
    id: p.id,
    endpoint,
    noCelular: () =>
      enviarPush.mock.calls
        .filter(([sub]) => sub.endpoint === endpoint)
        .map(([, corpo]) => JSON.parse(corpo) as NoCelular)
        // A conta do Gmail de mentira não tem acesso guardado: o app pede para reconectar.
        .filter((m) => m.title !== "Reconecte o Gmail"),
    emails: () =>
      rede
        .para("api.resend.com")
        .map((c) => JSON.parse(c.corpo) as { to: string[]; subject: string; text: string })
        .filter((e) => e.to.includes(data!.email as string)),
  };
}

async function monitor(userId: string, origin: string, destination: string, over: object = {}) {
  const dias = origin === "SDU" ? [0, 1] : [4, 5];
  const { data, error } = await admin()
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
      target_cents: 25000,
      margin_cents: 1000,
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
      ...over,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function voo(userId: string, rota: string, departs_at: string) {
  const b = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator: `T${departs_at.slice(8, 13)}`, airline: "G3" })
    .select("id")
    .single();
  expect(b.error).toBeNull();
  const [origin, destination] = rota.split(">");
  await certo(
    admin().from("flights").insert({
      booking_id: b.data!.id,
      user_id: userId,
      airline: "G3",
      origin,
      destination,
      departs_at,
      checkin_done: true,
    }),
  );
}

const alerta = (userId: string, monitor_id: string, dia: string, cents: number, em: string) =>
  certo(
    admin()
      .from("price_alerts")
      .insert({
        user_id: userId,
        monitor_id,
        flight_date: dia,
        departs_local: `${dia}T18:00`,
        airline: "LA",
        flight_number: "LA3000",
        price_cents: cents,
        signals: ["at_target"],
        created_at: em,
      }),
  );

/** Um e-mail de compra lido e à espera em Importar. */
async function noGmail(userId: string, em: string, locator: string, departure_local: string) {
  const db = admin();
  await certo(
    db
      .from("mail_accounts")
      .upsert(
        { user_id: userId, provider: "gmail", email: "fulano@example.com", status: "active" },
        { onConflict: "user_id" },
      ),
  );
  const scan = await db
    .from("mail_scans")
    .insert({ user_id: userId, kind: "sync", status: "review", created_at: em, finished_at: em })
    .select("id")
    .single();
  expect(scan.error).toBeNull();
  const m = await db
    .from("mail_messages")
    .insert({
      user_id: userId,
      scan_id: scan.data!.id,
      provider_message_id: `importante-${locator}`,
      status: "extracted",
      class: "confirmation",
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  const leg = {
    airline: "G3",
    flight_number: "",
    origin: "GIG",
    destination: "SSA",
    departure_local,
    arrival_local: "",
    passenger: "",
  };
  await certo(
    db.from("import_candidates").insert({
      user_id: userId,
      message_id: m.data!.id,
      received_at: em,
      created_at: em,
      draft: { ...emptyDraft(), source: "email", airline: "G3", locator, legs: [leg] },
    }),
  );
}

describe("um canal só", () => {
  // Segunda, meio-dia em Brasília; o check-in da Gol abre 48 horas antes.
  const AGORA = "2027-03-01T15:00:00Z";
  async function comCheckin(prefixo: string) {
    const p = await pessoa(prefixo);
    await voo(p.id, "SDU>CGH", "2027-03-03T10:00:00Z");
    await certo(admin().from("flights").update({ checkin_done: false }).eq("user_id", p.id));
    // Sem cidade de casa, não há aviso de volta por comprar.
    await certo(admin().from("profiles").update({ home_city: null }).eq("id", p.id));
    return p;
  }

  it("o celular recebeu: nenhum e-mail", async () => {
    const p = await comCheckin("celular");
    await ciclo(AGORA);
    const [aviso, ...outros] = p.noCelular();
    expect(outros).toEqual([]);
    expect(aviso.title).toBe("Check-in aberto: SDU → CGH");
    expect(aviso.botoes.map((b) => b.rotulo)).toEqual(["Fazer check-in", "Ver a passagem"]);
    expect(p.emails()).toEqual([]);
  });

  it("o celular falhou: vai por e-mail, com os botões em links, e não repete", async () => {
    const p = await comCheckin("email");
    enviarPush.mockRejectedValue(Object.assign(new Error("fora"), { statusCode: 500 }));
    await ciclo(AGORA);
    await ciclo(depois(AGORA, 10));
    expect(p.emails()).toHaveLength(1);
    expect(p.emails()[0].text).toContain("Fazer check-in: https://");
  });

  it("o teste de envio continua passando por todos os canais", async () => {
    const p = await pessoa("teste");
    expect(await enviarTeste(p.id, AGORA)).toBe("Enviado por: push, email.");
  });
});

describe("exemplo 3: uma mensagem de preço por manhã", () => {
  // Terça, 7h05 em Brasília.
  const MANHA = "2027-03-02T10:05:00Z";

  it("espera o monitor que checa logo e junta os preços dos dois numa mensagem", async () => {
    const p = await pessoa("manha");
    const datas = {
      kind: "dates",
      rule: {
        kind: "dates",
        ranges: [{ start: "2027-04-01", end: "2027-04-30", from: "00:00", to: "23:59" }],
      },
    };
    const a = await monitor(p.id, "SDU", "CGH", datas);
    const b = await monitor(p.id, "CGH", "SDU", {
      ...datas,
      next_check_at: depois(MANHA, 20),
    });
    await alerta(p.id, a, "2027-04-04", 24800, MANHA);
    await ciclo(depois(MANHA, 5));
    expect(p.noCelular()).toEqual([]);

    // O segundo monitor checou e também achou preço.
    await certo(
      admin().from("price_monitors").update({ next_check_at: "2027-03-03T10:20:00Z" }).eq("id", b),
    );
    await alerta(p.id, b, "2027-04-08", 23000, depois(MANHA, 20));
    await ciclo(depois(MANHA, 25));
    await ciclo(depois(MANHA, 30));
    const [msg, ...outras] = p.noCelular();
    expect(outras).toEqual([]);
    expect(msg.title).toMatch(/^2 preços no seu teto, a partir de R\$\s230,00$/);
    expect(msg.body).toContain("SDU → CGH");
    expect(msg.botoes.map((x) => x.rotulo)).toEqual(["Comprar", "Ver todos"]);
    const { data } = await admin()
      .from("price_alerts")
      .select("channels, sent_at")
      .eq("user_id", p.id);
    expect(data).toHaveLength(2);
    expect(data!.every((l) => l.sent_at && l.channels.includes("push"))).toBe(true);
  });

  it("não espera para sempre: depois de 40 minutos, sai o que há", async () => {
    const p = await pessoa("espera");
    const m = await monitor(p.id, "SDU", "CGH", { active: false });
    await monitor(p.id, "CGH", "SDU", { active: true, next_check_at: depois(MANHA, 65) });
    await alerta(p.id, m, "2027-04-04", 24800, MANHA);
    await ciclo(depois(MANHA, 39));
    expect(p.noCelular().filter((x) => x.title.startsWith("Preço"))).toEqual([]);
    await ciclo(depois(MANHA, 40));
    expect(p.noCelular().filter((x) => x.title.startsWith("Preço"))).toHaveLength(1);
  });

  it("o preço de uma pessoa nunca entra na mensagem de outra", async () => {
    const [ana, bruno] = [await pessoa("ana"), await pessoa("bruno")];
    for (const [p, dia] of [
      [ana, "2027-04-04"],
      [bruno, "2027-04-11"],
    ] as const)
      await alerta(p.id, await monitor(p.id, "SDU", "CGH", { active: false }), dia, 24800, MANHA);
    await ciclo(MANHA);
    expect(ana.noCelular()).toHaveLength(1);
    expect(ana.noCelular()[0].body).toContain("04/04");
    expect(bruno.noCelular()).toHaveLength(1);
    expect(bruno.noCelular()[0].body).toContain("11/04");
  });
});

describe("exemplo 4: 7 dias antes, sem passagem", () => {
  // Domingo, 07/03/2027; a semana de 07/03 está comprada, a de 14/03 não.
  const AS_7H55 = "2027-03-07T10:55:00Z";
  const AS_8H = "2027-03-07T11:00:00Z";
  async function comRotina(prefixo: string) {
    const p = await pessoa(prefixo);
    const ida = await monitor(p.id, "SDU", "CGH");
    await monitor(p.id, "CGH", "SDU");
    await voo(p.id, "SDU>CGH", "2027-03-08T10:00:00Z");
    await voo(p.id, "CGH>SDU", "2027-03-11T22:00:00Z");
    await certo(
      admin().from("price_observations").insert({
        monitor_id: ida,
        user_id: p.id,
        flight_date: "2027-03-14",
        departs_local: "2027-03-14T18:05",
        airline: "G3",
        flight_number: "G31000",
        price_cents: 39200,
        provider: "travelpayouts",
        transfers: 0,
        observed_at: "2027-03-07T10:10:00Z",
      }),
    );
    const falta = () => p.noCelular().filter((m) => m.title.startsWith("Falta"));
    return { ...p, falta };
  }

  it("um aviso às 8h com o menor preço, mesmo acima do teto; não repete nos ciclos nem nos dias", async () => {
    const p = await comRotina("falta");
    await ciclo(AS_7H55);
    expect(p.falta()).toEqual([]);
    await ciclo(AS_8H);
    await ciclo(depois(AS_8H, 5));
    await ciclo(depois(AS_8H, 24 * 60));
    const [aviso, ...outros] = p.falta();
    expect(outros).toEqual([]);
    expect(aviso.title).toBe("Faltam a ida de 14 ou 15/03 e a volta de 18 ou 19/03");
    expect(aviso.body).toMatch(/^Faltam 7 dias\./);
    expect(aviso.body).toMatch(
      /Ida: R\$\s392, dom 14\/03 às 18:05, não confirmado no Google, acima do teto\./,
    );
    expect(aviso.botoes.map((b) => b.rotulo)).toEqual(["Ver o voo", "Não viajo"]);
    expect(aviso.botoes[0].href).toContain("/app/comprar?");
  });

  it("'Não viajo' na semana: nada", async () => {
    const p = await comRotina("nao-viaja");
    await certo(
      admin()
        .from("trechos_sem_viagem")
        .insert([
          { user_id: p.id, de: "Rio de Janeiro", para: "São Paulo", dia: "2027-03-14" },
          { user_id: p.id, de: "São Paulo", para: "Rio de Janeiro", dia: "2027-03-18" },
        ]),
    );
    await ciclo(AS_8H);
    expect(p.falta()).toEqual([]);
  });
});

describe("o que espera o domingo", () => {
  // Sábado e domingo, 9h em Brasília.
  const SABADO = "2027-03-06T12:00:00Z";
  const DOMINGO = "2027-03-07T12:00:00Z";

  it("exemplos 12 e 13: passagem nova para daqui a um mês e crédito de 30 dias, só no resumo", async () => {
    const p = await pessoa("domingo");
    await noGmail(p.id, SABADO, "LONGE1", "2027-04-08T07:00");
    await certo(
      admin().from("refunds_credits").insert({
        user_id: p.id,
        kind: "credit",
        provider: "Gol",
        amount_cents: 10000,
        issued_on: "2026-04-01",
        expires_on: "2027-03-30",
      }),
    );
    await ciclo(depois(SABADO, 5));
    expect(p.noCelular()).toEqual([]);
    await ciclo(DOMINGO);
    await ciclo(depois(DOMINGO, 5));
    const [resumo, ...outros] = p.noCelular();
    expect(outros).toEqual([]);
    expect(resumo.title).toMatch(/^Sua semana/);
    expect(resumo.body).toContain("Para resolver");
    expect(resumo.body).toContain("1 passagem nova do Gmail espera você conferir.");
    expect(resumo.body).toContain("Crédito vence em 23 dias");
  });

  it("exemplo 11: passagem nova com voo em 3 dias, na hora", async () => {
    const p = await pessoa("perto");
    await noGmail(p.id, SABADO, "PERTO1", "2027-03-09T07:00");
    await ciclo(depois(SABADO, 5));
    expect(p.noCelular()).toMatchObject([
      { title: "Passagens novas no Gmail", botoes: [{ rotulo: "Conferir" }] },
    ]);
  });

  it("duas leituras seguidas, a primeira só com voo longe: um aviso, o da segunda", async () => {
    const p = await pessoa("leituras");
    await noGmail(p.id, SABADO, "LONGE2", "2027-04-08T07:00");
    await noGmail(p.id, depois(SABADO, 60), "PERTO2", "2027-03-09T07:00");
    await ciclo(depois(SABADO, 65));
    expect(p.noCelular().map((m) => m.title)).toEqual(["Passagens novas no Gmail"]);
  });

  it("falha nos preços: espera até o meio-dia; depois o resumo sai com as pendências", async () => {
    const p = await pessoa("sem-preco");
    await monitor(p.id, "SDU", "CGH");
    await certo(
      admin().from("refunds_credits").insert({
        user_id: p.id,
        kind: "credit",
        provider: "Gol",
        amount_cents: 10000,
        issued_on: "2026-04-01",
        expires_on: "2027-03-30",
      }),
    );
    const resumos = () => p.noCelular().filter((m) => m.title.startsWith("Sua semana"));
    const daRede = globalThis.fetch;
    vi.stubGlobal("fetch", (entrada: RequestInfo | URL, init?: RequestInit) =>
      String(entrada instanceof Request ? entrada.url : entrada).includes("/price_checks")
        ? Promise.resolve(json({ message: "falha plantada pelo teste" }, 500))
        : daRede(entrada, init),
    );
    try {
      await ciclo(DOMINGO);
      expect(resumos()).toEqual([]);
      await ciclo(depois(DOMINGO, 180));
    } finally {
      vi.stubGlobal("fetch", daRede);
    }
    expect(resumos()).toHaveLength(1);
    expect(resumos()[0].body).toContain("Crédito vence em 23 dias");
    expect(resumos()[0].body).toContain("Hoje não consegui ver os preços");
    expect(resumos()[0].body).not.toContain("nada para comprar");
  });

  it("exemplo 13: na última semana do crédito, na hora, mesmo que o de 30 dias já tenha saído", async () => {
    const p = await pessoa("credito");
    const c = await admin()
      .from("refunds_credits")
      .insert({
        user_id: p.id,
        kind: "credit",
        provider: "Gol",
        amount_cents: 10000,
        issued_on: "2026-04-01",
        expires_on: "2027-03-13",
      })
      .select("id")
      .single();
    expect(c.error).toBeNull();
    await certo(
      admin()
        .from("notification_log")
        .insert({
          user_id: p.id,
          event_key: `alert:credit:${c.data!.id}`,
          title: "Crédito vence em 30 dias",
          channels: ["email"],
          status: "sent",
          attempts: 1,
        }),
    );
    await ciclo(SABADO);
    await ciclo(depois(SABADO, 5));
    expect(p.noCelular().map((m) => m.title)).toEqual(["Crédito vence em 7 dias"]);
  });
});
