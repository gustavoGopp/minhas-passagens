// "Compra protegida" (tabela aprovada em 24/12/2026): o agendador avisa até quando dá para
// desistir de uma compra que não bate com a rotina. O texto e os casos estão em
// src/lib/protecao/desistencia.test.ts; aqui, o caminho pelo banco até a mensagem.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { emptyDraft } from "@/lib/trips/draft";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const { runTick } = await import("@/lib/jobs/tick");
const { comprasNoPrazo } = await import("@/lib/mail/mudancas-repo");

const pessoas: PessoaTeste[] = [];
let chat = 9700;
beforeAll(() =>
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
  }),
);
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function pessoa() {
  const p = await novaPessoa("compra-protegida");
  pessoas.push(p);
  const db = admin();
  const meuChat = chat++;
  const alvo = { user_id: p.id, kind: "weekly", target_cents: 30000, horizon_weeks: 8 };
  for (const r of [
    await db
      .from("profiles")
      .update({ notify_telegram: true, home_city: "Rio de Janeiro" })
      .eq("id", p.id),
    await db
      .from("telegram_links")
      .insert({ user_id: p.id, chat_id: meuChat, linked_at: new Date().toISOString() }),
    await db.from("mail_accounts").insert({ user_id: p.id, history_id: "1", auto_sync: false }),
    // Ligados só para dizer a rotina: já checados, não entram na busca de preço.
    await db.from("price_monitors").insert(
      [
        { ...alvo, origin: "SDU", destination: "CGH", rule: PONTE_AEREA.rioSp.rule },
        { ...alvo, origin: "CGH", destination: "SDU", rule: PONTE_AEREA.spRio.rule },
      ].map((m) => ({ ...m, next_check_at: "2099-01-01T00:00:00Z" })),
    ),
  ])
    expect(r.error).toBeNull();
  const recebidos = () =>
    rede
      .para("api.telegram.org")
      .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
      .filter((c) => c.chat_id === meuChat)
      .map((c) => c.text);
  return { id: p.id, recebidos };
}

// Segunda, 08/03/2027, 10h em Brasília. A compra chegou às 9h.
const AGORA = "2027-03-08T13:00:00Z";
const COMPROU = "2027-03-08T12:00:00Z";
let msg = 0;

/** O e-mail de confirmação de uma compra, já lido pelo app. */
async function compra(userId: string, partida: string, locator: string, recebido = COMPROU) {
  const db = admin();
  const scan = await db
    .from("mail_scans")
    .insert({ user_id: userId, kind: "sync", status: "review", created_at: AGORA })
    .select("id")
    .single();
  const m = await db
    .from("mail_messages")
    .insert({
      user_id: userId,
      scan_id: scan.data!.id,
      provider_message_id: `compra-${++msg}`,
      status: "extracted",
      class: "confirmation",
    })
    .select("id")
    .single();
  const c = await db
    .from("import_candidates")
    .insert({
      user_id: userId,
      message_id: m.data!.id,
      received_at: recebido,
      created_at: AGORA,
      draft: {
        ...emptyDraft(),
        source: "email",
        airline: "G3",
        locator,
        purchased_on: "2027-03-08",
        legs: [
          {
            airline: "G3",
            flight_number: "",
            origin: "SDU",
            destination: "CGH",
            departure_local: partida,
            arrival_local: "",
            passenger: "",
          },
        ],
      },
    })
    .select("id")
    .single();
  expect(c.error).toBeNull();
  return c.data!.id as string;
}
const ciclo = (now: string) => runTick({ now, recordTick: false });

describe("24 horas para desistir da compra", () => {
  it("fora da rotina: avisa uma vez, com a hora limite, e não repete depois de importar", async () => {
    const p = await pessoa();
    const id = await compra(p.id, "2027-04-07T10:00", "TESTE1");
    await ciclo(AGORA);
    const avisos = () => p.recebidos().filter((t) => t.startsWith("Confira a compra"));
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toContain("Foi isso mesmo?");
    expect(avisos()[0]).toContain("sem custo até terça, 9h.");

    // Importou sem mudar nada: é a mesma compra, com a mesma chave.
    const db = admin();
    const b = await db
      .from("bookings")
      .insert({ user_id: p.id, locator: "TESTE1", airline: "G3", purchased_on: "2027-03-08" })
      .select("id")
      .single();
    const f = await db.from("flights").insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-04-07T13:00:00Z",
    });
    expect(f.error).toBeNull();
    const u = await db
      .from("import_candidates")
      .update({ status: "imported", booking_id: b.data!.id })
      .eq("id", id);
    expect(u.error).toBeNull();
    await ciclo("2027-03-08T13:05:00Z");
    expect(avisos()).toHaveLength(1);
  });

  it("importada antes de o agendador ver o e-mail: avisa do mesmo jeito", async () => {
    const p = await pessoa();
    const id = await compra(p.id, "2027-04-07T10:00", "TESTE2");
    const db = admin();
    const b = await db
      .from("bookings")
      .insert({ user_id: p.id, locator: "TESTE2", airline: "G3", purchased_on: "2027-03-08" })
      .select("id")
      .single();
    await db.from("flights").insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-04-07T13:00:00Z",
    });
    await db
      .from("import_candidates")
      .update({ status: "imported", booking_id: b.data!.id })
      .eq("id", id);
    await ciclo(AGORA);
    const [aviso] = p.recebidos().filter((t) => t.startsWith("Confira a compra"));
    expect(aviso).toContain(`/app/passagens/${b.data!.id}`);
  });

  it("dois e-mails da mesma compra: importada, o prazo continua o do primeiro", async () => {
    const p = await pessoa();
    const primeiro = await compra(p.id, "2027-04-07T10:00", "TESTE5");
    const segundo = await compra(p.id, "2027-04-07T10:00", "TESTE5", "2027-03-08T12:40:00Z");
    await ciclo(AGORA);
    const db = admin();
    const b = await db
      .from("bookings")
      .insert({ user_id: p.id, locator: "TESTE5", airline: "G3", purchased_on: "2027-03-08" })
      .select("id")
      .single();
    await db.from("flights").insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "G3",
      origin: "SDU",
      destination: "CGH",
      departs_at: "2027-04-07T13:00:00Z",
    });
    // Como a tela de Importar grava: só o mais novo fica "imported".
    for (const [id, status] of [
      [segundo, "imported"],
      [primeiro, "dismissed"],
    ])
      await db.from("import_candidates").update({ status, booking_id: b.data!.id }).eq("id", id);
    await ciclo("2027-03-08T13:05:00Z");
    const avisos = p.recebidos().filter((t) => t.startsWith("Confira a compra"));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("até terça, 9h.");
    const [compraNoPrazo] = await comprasNoPrazo(db, p.id, AGORA);
    expect(Date.parse(compraNoPrazo.recebidoEm)).toBe(Date.parse(COMPROU));
  });

  it("compra de sempre: nenhum aviso do prazo", async () => {
    const p = await pessoa();
    await compra(p.id, "2027-04-05T07:00", "TESTE3");
    await ciclo(AGORA);
    expect(p.recebidos().filter((t) => t.startsWith("Confira a compra"))).toEqual([]);
  });

  it("passadas as 24 horas, não avisa mais", async () => {
    const p = await pessoa();
    await compra(p.id, "2027-04-07T10:00", "TESTE4");
    await ciclo("2027-03-09T13:00:00Z");
    expect(p.recebidos().filter((t) => t.startsWith("Confira a compra"))).toEqual([]);
  });
});
