// Fluxo (PR 7 do plano de 02/12, M5 e B5): o aviso era enviado e só depois anotado.
// Se a anotação falhasse, o mesmo aviso saía de novo a cada 5 minutos e gastava os
// 100 e-mails por dia do plano grátis. Agora ele é anotado como "enviando" antes de
// sair. E o "Enviar teste" tem limite de 5 por dia por conta.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MAX_ATTEMPTS, SENDING_RETRY_MINUTES } from "@/lib/notify/delivery";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
const { enviarPush } = vi.hoisted(() => ({ enviarPush: vi.fn(async () => ({ statusCode: 201 })) }));
vi.mock("web-push", () => ({ default: { sendNotification: enviarPush } }));

const { runTick } = await import("@/lib/jobs/tick");
const { enviarTeste, TESTES_POR_DIA } = await import("@/lib/notify/acoes");

// Meio-dia em São Paulo (fora da janela silenciosa).
const AGORA = "2027-03-01T15:00:00Z";
const PARTIDA = "2027-03-03T10:00:00Z";
const depois = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

/** Falha plantada: a gravação em notification_log com este status responde 500. */
const banco = { falharStatus: null as string | null, falharCarimbo: false };

const pessoas: PessoaTeste[] = [];
let chatSeguinte = 7000;

beforeAll(() => {
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "oauth2.googleapis.com": () => json({ error: "invalid_grant" }, 400),
  });
  const redeFalsa = globalThis.fetch;
  vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    const corpo = typeof init?.body === "string" ? init.body : "";
    if (
      banco.falharStatus &&
      url.includes("/rest/v1/notification_log") &&
      corpo.includes(`"status":"${banco.falharStatus}"`)
    )
      return json({ message: "falha plantada pelo teste" }, 500);
    // O carimbo é a única gravação em price_alerts que leva só a hora da tentativa.
    if (
      banco.falharCarimbo &&
      url.includes("/rest/v1/price_alerts") &&
      init?.method === "PATCH" &&
      /^\{"last_attempt_at":"[^"]+"\}$/.test(corpo)
    )
      return json({ message: "falha plantada pelo teste" }, 500);
    return redeFalsa(entrada, init);
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function pessoaComTelegram(prefixo: string) {
  const p = await novaPessoa(prefixo);
  pessoas.push(p);
  const chat = chatSeguinte++;
  const db = admin();
  expect(
    (await db.from("profiles").update({ notify_telegram: true }).eq("id", p.id)).error,
  ).toBeNull();
  expect(
    (await db.from("telegram_links").insert({ user_id: p.id, chat_id: chat, linked_at: AGORA }))
      .error,
  ).toBeNull();
  return { p, chat };
}

/** Passagem da Gol com check-in aberto: gera um aviso de check-in. */
async function comVoo(p: PessoaTeste, locator: string) {
  const db = admin();
  const b = await db
    .from("bookings")
    .insert({ user_id: p.id, locator, airline: "G3", amount_cents: 50000 })
    .select("id")
    .single();
  expect(b.error).toBeNull();
  const f = await db.from("flights").insert({
    booking_id: b.data!.id,
    user_id: p.id,
    airline: "G3",
    flight_number: "G31000",
    origin: "SDU",
    destination: "CGH",
    departs_at: PARTIDA,
    arrives_at: depois(PARTIDA, 65),
  });
  expect(f.error).toBeNull();
}

const mensagens = (chat: number, comeco: string) =>
  rede
    .para("api.telegram.org")
    .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
    .filter((m) => m.chat_id === chat && m.text.startsWith(comeco));

async function registros(userId: string, chave: string) {
  const { data, error } = await admin()
    .from("notification_log")
    .select("event_key, status, attempts, channels")
    .eq("user_id", userId)
    .like("event_key", chave);
  expect(error).toBeNull();
  return data ?? [];
}

describe("aviso de check-in: anotação que falha depois do envio", () => {
  let ana: PessoaTeste;
  let chat = 0;
  const CHECKIN = "Check-in aberto: SDU → CGH";

  beforeAll(async () => {
    ({ p: ana, chat } = await pessoaComTelegram("repete-ana"));
    await comVoo(ana, "TESTE7");
  });

  it("1º ciclo: o aviso sai uma vez; a anotação do resultado falha e fica 'enviando'", async () => {
    banco.falharStatus = "sent";
    await runTick({ now: AGORA, recordTick: false });
    banco.falharStatus = null;
    expect(mensagens(chat, CHECKIN)).toHaveLength(1);
    const log = await registros(ana.id, "checkin-open:%");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ status: "sending", attempts: 1 });
  });

  it("ciclos seguintes (5, 10 e 30 min depois): nada é reenviado", async () => {
    for (const min of [5, 10, 30]) await runTick({ now: depois(AGORA, min), recordTick: false });
    expect(mensagens(chat, CHECKIN)).toHaveLength(1);
  });

  it(`só depois de ${SENDING_RETRY_MINUTES} min o app tenta mais uma vez, e aí anota 'sent'`, async () => {
    await runTick({ now: depois(AGORA, SENDING_RETRY_MINUTES), recordTick: false });
    expect(mensagens(chat, CHECKIN)).toHaveLength(2);
    const log = await registros(ana.id, "checkin-open:%");
    expect(log[0]).toMatchObject({ status: "sent", attempts: 2, channels: ["telegram"] });
    await runTick({ now: depois(AGORA, SENDING_RETRY_MINUTES + 5), recordTick: false });
    expect(mensagens(chat, CHECKIN)).toHaveLength(2);
  });
});

describe("aviso de check-in: sem conseguir anotar antes, nada sai", () => {
  it("a anotação 'enviando' falha: nenhuma mensagem, nenhum registro", async () => {
    const { p, chat } = await pessoaComTelegram("repete-bia");
    await comVoo(p, "TESTE8");
    banco.falharStatus = "sending";
    await runTick({ now: AGORA, recordTick: false });
    banco.falharStatus = null;
    expect(mensagens(chat, "Check-in aberto")).toHaveLength(0);
    expect(await registros(p.id, "checkin-open:%")).toHaveLength(0);
  });
});

describe("aviso de preço: anotação que falha depois do envio", () => {
  it("o aviso de preço sai uma vez e não é reenviado no ciclo seguinte", async () => {
    const { p, chat } = await pessoaComTelegram("repete-caio");
    const db = admin();
    const m = await db
      .from("price_monitors")
      .insert({
        user_id: p.id,
        kind: "dates",
        origin: "SDU",
        destination: "CGH",
        rule: {
          kind: "dates",
          ranges: [{ start: "2027-03-10", end: "2027-03-10", from: "06:00", to: "10:00" }],
        },
        target_cents: 25000,
        provider: "travelpayouts",
        frequency: "daily",
        active: false,
      })
      .select("id")
      .single();
    expect(m.error).toBeNull();
    const a = await db.from("price_alerts").insert({
      monitor_id: m.data!.id,
      user_id: p.id,
      flight_date: "2027-03-10",
      departs_local: "2027-03-10T07:00",
      airline: "G3",
      flight_number: "G3 1000",
      price_cents: 24000,
      signals: ["target"],
    });
    expect(a.error).toBeNull();

    // Falham as duas anotações do resultado: em notification_log (plantada aqui) e,
    // por consequência, nada garante a de price_alerts. O que segura é o "enviando".
    banco.falharStatus = "sent";
    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    await db.from("price_alerts").update({ sent_at: null, channels: [] }).eq("user_id", p.id);
    await runTick({ now: depois(AGORA, 5), recordTick: false });
    await runTick({ now: depois(AGORA, 10), recordTick: false });
    banco.falharStatus = null;
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
  });
});

/** Monitor parado (não é checado pelo ciclo), só para pendurar avisos de preço. */
async function novoMonitor(p: PessoaTeste) {
  const m = await admin()
    .from("price_monitors")
    .insert({
      user_id: p.id,
      kind: "dates",
      origin: "SDU",
      destination: "CGH",
      rule: {
        kind: "dates",
        ranges: [{ start: "2027-03-10", end: "2027-03-12", from: "06:00", to: "10:00" }],
      },
      target_cents: 25000,
      provider: "travelpayouts",
      frequency: "daily",
      active: false,
    })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  return m.data!.id as string;
}

async function novoAlerta(p: PessoaTeste, monitorId: string, data: string, criadoEm?: string) {
  const a = await admin()
    .from("price_alerts")
    .insert({
      monitor_id: monitorId,
      user_id: p.id,
      flight_date: data,
      departs_local: `${data}T07:00`,
      airline: "G3",
      flight_number: "G3 1000",
      price_cents: 24000,
      signals: ["target"],
      ...(criadoEm ? { created_at: criadoEm } : {}),
    })
    .select("id")
    .single();
  expect(a.error).toBeNull();
  return a.data!.id as string;
}

async function alerta(id: string) {
  const { data, error } = await admin()
    .from("price_alerts")
    .select("sent_at, channels, last_error")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data!;
}

// Revisão limpa do PR 112, achado 1.
describe("aviso de preço: alerta novo depois de um envio já anotado", () => {
  it("o alerta que chegou depois do envio não é dado como enviado: ele sai", async () => {
    const { p, chat } = await pessoaComTelegram("repete-gabi");
    const monitor = await novoMonitor(p);
    const a = await novoAlerta(p, monitor, "2027-03-10");
    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);

    // A marca em price_alerts falhou (o alerta A continua pendente) e, no mesmo ciclo,
    // a checagem de preços achou outra data (alerta C).
    const db = admin();
    expect(
      (await db.from("price_alerts").update({ sent_at: null, channels: [] }).eq("id", a)).error,
    ).toBeNull();
    const c = await novoAlerta(p, monitor, "2027-03-12", AGORA);

    await runTick({ now: depois(AGORA, 5), recordTick: false });
    // A já saiu: é só marcado, sem sair de novo. C não pode ser marcado junto.
    expect((await alerta(a)).sent_at).not.toBeNull();
    expect((await alerta(c)).sent_at).toBeNull();

    await runTick({ now: depois(AGORA, 10), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(2);
    expect(await alerta(c)).toMatchObject({ channels: ["telegram"] });

    await runTick({ now: depois(AGORA, 15), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(2);
  });
});

// Revisão limpa do PR 112, achado 2.
describe("aviso de preço: 'enviando' que esgotou as tentativas", () => {
  it("é encerrado com o motivo, sem sair de novo e sem ficar pendente para sempre", async () => {
    const { p, chat } = await pessoaComTelegram("repete-hugo");
    const a = await novoAlerta(p, await novoMonitor(p), "2027-03-10");
    const log = await admin()
      .from("notification_log")
      .insert({
        user_id: p.id,
        event_key: `price:${a}`,
        title: "Preço SDU → CGH",
        channels: [],
        status: "sending",
        attempts: MAX_ATTEMPTS,
        last_attempt_at: depois(AGORA, -600),
        sent_at: depois(AGORA, -600),
      });
    expect(log.error).toBeNull();

    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(0);
    const fim = await alerta(a);
    expect(fim.sent_at).not.toBeNull();
    expect(fim.channels).toEqual([]);
    expect(fim.last_error).toMatch(/não confirmado/i);
  });
});

// Revisão do commit 4323899 (PR 112), caso 1: `created_at` do alerta é o início da
// checagem, não a hora em que a linha foi gravada. Ele pode ser anterior ao envio.
describe("aviso de preço: alerta gravado depois do envio, com data de criação anterior", () => {
  it("não é dado como enviado: ele sai no ciclo seguinte", async () => {
    const { p, chat } = await pessoaComTelegram("repete-iris");
    const monitor = await novoMonitor(p);
    const a = await novoAlerta(p, monitor, "2027-03-10", depois(AGORA, -2));
    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);

    // A marca em price_alerts falhou. Uma checagem que começou antes do envio gravou
    // o alerta C só agora: a data de criação dele é anterior à hora do envio.
    const db = admin();
    expect(
      (await db.from("price_alerts").update({ sent_at: null, channels: [] }).eq("id", a)).error,
    ).toBeNull();
    const c = await novoAlerta(p, monitor, "2027-03-12", depois(AGORA, -1));

    await runTick({ now: depois(AGORA, 5), recordTick: false });
    expect((await alerta(a)).sent_at).not.toBeNull();
    expect((await alerta(c)).sent_at).toBeNull();
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);

    await runTick({ now: depois(AGORA, 10), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(2);
    expect(await alerta(c)).toMatchObject({ channels: ["telegram"] });
  });
});

// Caso 2: a chave do aviso vinha do alerta com o voo mais cedo. Um alerta novo com
// voo anterior trocava a chave, e o que já tinha saído saía de novo.
describe("aviso de preço: alerta novo com voo anterior ao que já saiu", () => {
  it("o que já saiu não sai de novo; só o novo sai", async () => {
    const { p, chat } = await pessoaComTelegram("repete-joao");
    const monitor = await novoMonitor(p);
    const a = await novoAlerta(p, monitor, "2027-03-12", depois(AGORA, -2));
    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);

    const db = admin();
    expect(
      (await db.from("price_alerts").update({ sent_at: null, channels: [] }).eq("id", a)).error,
    ).toBeNull();
    const b = await novoAlerta(p, monitor, "2027-03-10", depois(AGORA, 1));

    await runTick({ now: depois(AGORA, 5), recordTick: false });
    // A só é marcado. Nenhuma mensagem nova neste ciclo.
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    expect((await alerta(a)).sent_at).not.toBeNull();
    expect((await alerta(b)).sent_at).toBeNull();

    await runTick({ now: depois(AGORA, 10), recordTick: false });
    const todas = mensagens(chat, "Preço SDU → CGH");
    expect(todas).toHaveLength(2);
    expect(todas[1].text).toContain("10/03");
    expect(todas[1].text).not.toContain("12/03");
    expect(await alerta(b)).toMatchObject({ channels: ["telegram"] });
  });
});

// Caso 3: ao desistir de um "enviando", o grupo inteiro era encerrado, inclusive um
// alerta novo que nunca foi tentado.
describe("aviso de preço: desistência não leva junto o alerta que nunca foi tentado", () => {
  it("só o alerta daquela tentativa é encerrado; o novo sai", async () => {
    const { p, chat } = await pessoaComTelegram("repete-karen");
    const monitor = await novoMonitor(p);
    const tentadoEm = depois(AGORA, -600);
    const a = await novoAlerta(p, monitor, "2027-03-10", depois(AGORA, -700));
    const db = admin();
    expect(
      (await db.from("price_alerts").update({ last_attempt_at: tentadoEm }).eq("id", a)).error,
    ).toBeNull();
    const log = await db.from("notification_log").insert({
      user_id: p.id,
      event_key: `price:${a}`,
      title: "Preço SDU → CGH",
      channels: [],
      status: "sending",
      attempts: MAX_ATTEMPTS,
      last_attempt_at: tentadoEm,
      sent_at: tentadoEm,
    });
    expect(log.error).toBeNull();
    const c = await novoAlerta(p, monitor, "2027-03-12", depois(AGORA, -1));

    await runTick({ now: AGORA, recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(0);
    expect((await alerta(a)).last_error).toMatch(/não confirmado/i);
    expect(await alerta(c)).toMatchObject({ sent_at: null, last_error: null });

    await runTick({ now: depois(AGORA, 5), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    expect(await alerta(c)).toMatchObject({ channels: ["telegram"] });
  });
});

// Revisão limpa do PR 141, ponto 4: os dois caminhos que ainda não tinham teste próprio.
describe("aviso de preço: sem conseguir carimbar os alertas, nada sai", () => {
  it("o carimbo falha: nenhuma mensagem, nenhum registro; no ciclo seguinte o aviso sai", async () => {
    const { p, chat } = await pessoaComTelegram("repete-lia");
    const a = await novoAlerta(p, await novoMonitor(p), "2027-03-10");

    banco.falharCarimbo = true;
    await runTick({ now: AGORA, recordTick: false });
    banco.falharCarimbo = false;
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(0);
    expect(await registros(p.id, "price:%")).toEqual([]);
    expect(await alerta(a)).toMatchObject({ sent_at: null, last_error: null });

    await runTick({ now: depois(AGORA, 5), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    expect(await alerta(a)).toMatchObject({ channels: ["telegram"] });
  });
});

describe("aviso de preço: nova tentativa de um 'enviando', com alerta novo no grupo", () => {
  it(`só depois de ${SENDING_RETRY_MINUTES} min sai de novo, uma vez, com os dois alertas; depois nada`, async () => {
    const { p, chat } = await pessoaComTelegram("repete-mauro");
    const monitor = await novoMonitor(p);
    const a = await novoAlerta(p, monitor, "2027-03-10", depois(AGORA, -2));
    banco.falharStatus = "sent";
    await runTick({ now: AGORA, recordTick: false });
    banco.falharStatus = null;
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    expect(await registros(p.id, "price:%")).toMatchObject([{ status: "sending", attempts: 1 }]);

    const c = await novoAlerta(p, monitor, "2027-03-12", depois(AGORA, 1));
    await runTick({ now: depois(AGORA, 5), recordTick: false });
    await runTick({ now: depois(AGORA, 30), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(1);
    expect((await alerta(c)).sent_at).toBeNull();

    await runTick({ now: depois(AGORA, SENDING_RETRY_MINUTES), recordTick: false });
    const todas = mensagens(chat, "Preço SDU → CGH");
    expect(todas).toHaveLength(2);
    expect(todas[1].text).toContain("10/03");
    expect(todas[1].text).toContain("12/03");
    // Um registro só, com a mesma chave: o alerta novo não abriu outro aviso.
    expect(await registros(p.id, "price:%")).toMatchObject([
      { event_key: `price:${a}`, status: "sent", attempts: 2, channels: ["telegram"] },
    ]);
    expect(await alerta(a)).toMatchObject({ channels: ["telegram"] });
    expect(await alerta(c)).toMatchObject({ channels: ["telegram"] });

    await runTick({ now: depois(AGORA, SENDING_RETRY_MINUTES + 5), recordTick: false });
    expect(mensagens(chat, "Preço SDU → CGH")).toHaveLength(2);
  });
});

describe("'Enviar teste': limite por dia", () => {
  it(`os ${TESTES_POR_DIA} primeiros do dia saem; o seguinte é recusado; no outro dia volta`, async () => {
    const { p, chat } = await pessoaComTelegram("repete-duda");
    for (let i = 0; i < TESTES_POR_DIA; i++)
      expect(await enviarTeste(p.id, AGORA)).toBe("Enviado por: telegram.");
    expect(mensagens(chat, "Teste do Minhas Passagens")).toHaveLength(TESTES_POR_DIA);

    const recusa = await enviarTeste(p.id, depois(AGORA, 60));
    expect(recusa).toMatch(/limite de 5 testes por dia/i);
    expect(mensagens(chat, "Teste do Minhas Passagens")).toHaveLength(TESTES_POR_DIA);

    expect(await enviarTeste(p.id, depois(AGORA, 24 * 60))).toBe("Enviado por: telegram.");
  });

  it("dois testes ao mesmo tempo no fim da cota: só um sai", async () => {
    const { p, chat } = await pessoaComTelegram("repete-edu");
    for (let i = 0; i < TESTES_POR_DIA - 1; i++) await enviarTeste(p.id, AGORA);
    const r = await Promise.all([enviarTeste(p.id, AGORA), enviarTeste(p.id, AGORA)]);
    expect(r.filter((t) => t === "Enviado por: telegram.")).toHaveLength(1);
    expect(mensagens(chat, "Teste do Minhas Passagens")).toHaveLength(TESTES_POR_DIA);
  });

  it("sem canal configurado, o teste não gasta a cota", async () => {
    const p = await novaPessoa("repete-fabi");
    pessoas.push(p);
    expect(await enviarTeste(p.id, AGORA)).toMatch(/Nenhum canal configurado/);
    expect(await registros(p.id, "teste:%")).toHaveLength(0);
  });
});
