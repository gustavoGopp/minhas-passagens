// Quarta entrega (tabela aprovada em 23/12/2026): o agendador avisa que um e-mail mudou ou
// cancelou um voo cadastrado, e que há duas idas na mesma semana. O texto de cada caso está
// em src/lib/mail/mudancas.test.ts e src/lib/semanas/repetidas.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDraft } from "@/lib/trips/draft";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const { runTick } = await import("@/lib/jobs/tick");

// Segunda, 08/03/2027. O e-mail é lido no próprio dia.
const DE_MANHA = "2027-03-08T13:00:00Z";
const DEPOIS = "2027-03-08T13:05:00Z";
const DE_MADRUGADA = "2027-03-08T05:00:00Z";

const pessoas: PessoaTeste[] = [];
let chat = 9900;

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
  const p = await novaPessoa("mudanca");
  pessoas.push(p);
  const db = admin();
  const meuChat = chat++;
  for (const r of [
    await db
      .from("profiles")
      .update({ notify_telegram: true, home_city: "Rio de Janeiro" })
      .eq("id", p.id),
    await db
      .from("telegram_links")
      .insert({ user_id: p.id, chat_id: meuChat, linked_at: DE_MANHA }),
    await db.from("mail_accounts").insert({ user_id: p.id, history_id: "1", auto_sync: false }),
  ])
    expect(r.error).toBeNull();
  const recebidos = (comeco: string) =>
    rede
      .para("api.telegram.org")
      .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
      .filter((c) => c.chat_id === meuChat && c.text.startsWith(comeco))
      .map((c) => c.text);
  return { id: p.id, recebidos };
}

async function voo(userId: string, locator: string, rota: string, departs_at: string) {
  const [origin, destination] = rota.split(">");
  const b = await admin()
    .from("bookings")
    .insert({ user_id: userId, locator, airline: "G3" })
    .select("id")
    .single();
  const f = await admin()
    .from("flights")
    .insert({
      booking_id: b.data!.id,
      user_id: userId,
      airline: "G3",
      origin,
      destination,
      departs_at,
    })
    .select("id")
    .single();
  expect(f.error).toBeNull();
  return f.data!.id as string;
}

let msg = 0;
/** Um e-mail já lido pela leitura automática, esperando a pessoa conferir. */
async function emailLido(
  userId: string,
  em: string,
  draft: { locator: string; rota: string; partida: string; status?: "active" | "cancelled" },
  recebido = new Date(Date.now() + 60_000),
) {
  const db = admin();
  const scan = await db
    .from("mail_scans")
    .insert({ user_id: userId, kind: "sync", status: "review", created_at: em, finished_at: em })
    .select("id")
    .single();
  const m = await db
    .from("mail_messages")
    .insert({
      user_id: userId,
      scan_id: scan.data!.id,
      provider_message_id: `mudanca-${++msg}`,
      status: "extracted",
      class: draft.status === "cancelled" ? "cancellation" : "change",
    })
    .select("id")
    .single();
  const [origin, destination] = draft.rota.split(">");
  const c = await db.from("import_candidates").insert({
    user_id: userId,
    message_id: m.data!.id,
    // Depois de a passagem ter sido cadastrada (o relógio do banco é o de verdade).
    received_at: recebido.toISOString(),
    created_at: em,
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "G3",
      locator: draft.locator,
      status: draft.status ?? "active",
      legs: [
        {
          airline: "G3",
          flight_number: "",
          origin,
          destination,
          departure_local: draft.partida,
          arrival_local: "",
          passenger: "",
        },
      ],
    },
  });
  expect(c.error).toBeNull();
}
const ciclo = (now: string) => runTick({ now, recordTick: false });

describe("voo mudado por e-mail", () => {
  it("avisa uma vez, com antes e depois; o horário do app não muda; não diz 'passagem nova'", async () => {
    const p = await pessoa();
    const q = await pessoa();
    const f = await voo(p.id, "TESTE1", "CGH>SDU", "2027-03-18T22:00:00Z");
    await emailLido(p.id, DE_MANHA, {
      locator: "TESTE1",
      rota: "CGH>SDU",
      partida: "2027-03-18T20:30",
    });
    await ciclo(DE_MANHA);
    await ciclo(DEPOIS);
    const avisos = p.recebidos("Seu voo mudou: CGH → SDU");
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("Antes: qui 18/03 às 19:00. Depois: qui 18/03 às 20:30.");
    expect(avisos[0]).toContain("/app/passagens/importar");
    expect(p.recebidos("Passagens novas")).toEqual([]);
    expect(q.recebidos("Seu voo mudou")).toEqual([]);
    // Por causa do aviso, ela marca que não vai usar: o mesmo e-mail não avisa de novo.
    await admin().from("flights").update({ sem_uso: "nao_viajo" }).eq("id", f);
    await ciclo("2027-03-08T13:10:00Z");
    expect(p.recebidos("Mudou o voo que você não vai usar")).toEqual([]);
    const { data } = await admin().from("flights").select("departs_at").eq("id", f).single();
    expect(Date.parse(data!.departs_at)).toBe(Date.parse("2027-03-18T22:00:00Z"));
  });

  it("“não vou usar”: o agendador não lembra do check-in", async () => {
    const [p, q] = [await pessoa(), await pessoa()];
    const parado = await voo(p.id, "TESTE1", "SDU>CGH", "2027-03-09T12:00:00Z");
    await admin().from("flights").update({ sem_uso: "nao_viajo" }).eq("id", parado);
    await voo(q.id, "TESTE1", "SDU>CGH", "2027-03-09T12:00:00Z");
    await ciclo(DE_MANHA);
    expect(p.recebidos("Check-in")).toEqual([]);
    expect(q.recebidos("Check-in")).toHaveLength(1);
  });

  it("de madrugada, só o voo que sai nas próximas 24 horas", async () => {
    const p = await pessoa();
    await voo(p.id, "TESTE2", "SDU>CGH", "2027-03-08T21:00:00Z");
    await voo(p.id, "TESTE3", "CGH>SDU", "2027-03-18T22:00:00Z");
    await emailLido(p.id, DE_MADRUGADA, {
      locator: "TESTE2",
      rota: "SDU>CGH",
      partida: "2027-03-08T18:00",
      status: "cancelled",
    });
    await emailLido(p.id, DE_MADRUGADA, {
      locator: "TESTE3",
      rota: "CGH>SDU",
      partida: "2027-03-18T20:30",
    });
    await ciclo(DE_MADRUGADA);
    expect(p.recebidos("Voo cancelado pela companhia? SDU → CGH")).toHaveLength(1);
    expect(p.recebidos("Seu voo mudou")).toEqual([]);
    await ciclo(DE_MANHA);
    expect(p.recebidos("Voo cancelado")).toHaveLength(1);
    expect(p.recebidos("Seu voo mudou: CGH → SDU")).toHaveLength(1);
  });

  it("check-in marcado depois do e-mail não apaga o aviso", async () => {
    const p = await pessoa();
    const f = await voo(p.id, "TESTE8", "CGH>SDU", "2027-03-09T22:00:00Z");
    const partida = "2027-03-09T20:30";
    const antes = new Date(Date.now() - 60_000);
    await emailLido(p.id, DE_MANHA, { locator: "TESTE8", rota: "CGH>SDU", partida }, antes);
    const r = await admin().from("flights").update({ checkin_done: true }).eq("id", f);
    expect(r.error).toBeNull();
    await ciclo(DE_MANHA);
    expect(p.recebidos("Seu voo mudou? CGH → SDU")).toHaveLength(1);
  });

  it("aviso mais velho que o e-mail já importado não volta atrás", async () => {
    const p = await pessoa();
    await voo(p.id, "TESTE9", "CGH>SDU", "2027-03-19T00:00:00Z");
    const passagem = await admin().from("bookings").select("id").eq("user_id", p.id).single();
    const partida = "2027-03-18T20:30";
    await emailLido(p.id, DE_MANHA, { locator: "TESTE9", rota: "CGH>SDU", partida });
    const r = await admin()
      .from("import_candidates")
      .update({ status: "imported", booking_id: passagem.data!.id })
      .eq("user_id", p.id);
    expect(r.error).toBeNull();
    const antes = new Date(Date.now() - 3_600_000);
    await emailLido(p.id, DE_MANHA, { locator: "TESTE9", rota: "CGH>SDU", partida }, antes);
    await ciclo(DE_MANHA);
    expect(p.recebidos("Seu voo mudou")).toEqual([]);
  });

  it("passagem que o app não tem continua como 'Passagens novas no Gmail'", async () => {
    const p = await pessoa();
    await emailLido(p.id, DE_MANHA, {
      locator: "TESTE4",
      rota: "SDU>CGH",
      // Voo a até 7 dias; o de mais longe espera o domingo (exemplos 11 e 12 de 26/12/2026).
      partida: "2027-03-14T19:00",
    });
    await ciclo(DE_MANHA);
    expect(p.recebidos("Passagens novas no Gmail")).toHaveLength(1);
  });
});

describe("duas idas na mesma semana", () => {
  it("avisa uma vez, no lugar de 'Trecho faltando'", async () => {
    const p = await pessoa();
    const rule = {
      kind: "weekly",
      slots: [0, 1].map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
    };
    const m = await admin().from("price_monitors").insert({
      user_id: p.id,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule,
      target_cents: 25000,
      active: true,
      next_check_at: "2027-12-01T00:00:00Z",
    });
    expect(m.error).toBeNull();
    await voo(p.id, "TESTE5", "SDU>CGH", "2027-03-15T01:00:00Z");
    await voo(p.id, "TESTE6", "SDU>CGH", "2027-03-15T10:00:00Z");
    await voo(p.id, "TESTE7", "CGH>SDU", "2027-03-18T22:00:00Z");
    await ciclo(DE_MANHA);
    await ciclo(DEPOIS);
    expect(p.recebidos("Duas idas na mesma semana: dom 14/03 e seg 15/03")).toHaveLength(1);
    expect(p.recebidos("Trecho faltando")).toEqual([]);
  });
});
