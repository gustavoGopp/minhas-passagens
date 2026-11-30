// Fluxo: Ana e Bruno monitoram SDU → CGH no mesmo dia e o voo aparece no alvo.
// Só Ana tem ônibus nesse dia: o aviso dela diz "vale trocar"; o de Bruno, não.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return {
    getCurrentUser: async () => usuarioDaSessao(),
    getOptionalUser: async () => usuarioDaSessao(),
  };
});
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const { runTick } = await import("@/lib/jobs/tick");
const { saveIntegration } = await import("@/lib/integrations/repo");

// Meio-dia em São Paulo; o voo monitorado é numa quarta, 10/03/2027, das 6h às 10h.
const AGORA = "2027-03-01T15:00:00Z";
const DIA_DO_VOO = "2027-03-10";
const CHAT = { ana: 5151, bruno: 5252 };
const FRASE = "você tem ônibus nesse dia: vale trocar";

function travelpayoutsFalso(url: URL) {
  const data = url.searchParams.get("departure_at");
  return json({
    success: true,
    currency: "brl",
    data: [
      {
        origin: "SDU",
        destination: "CGH",
        price: 240,
        airline: "G3",
        flight_number: "1000",
        departure_at: `${data}T07:00:00-03:00`,
        transfers: 0,
        duration_to: 65,
      },
    ],
  });
}

let ana: PessoaTeste;
let bruno: PessoaTeste;

async function preparar(p: PessoaTeste, chat: number) {
  entrarComo(p);
  await saveIntegration(p.id, "travelpayouts", "token-tp-ficticio", true);
  const db = admin();
  const gravacoes = [
    await db.from("profiles").update({ notify_telegram: true }).eq("id", p.id),
    await db.from("telegram_links").insert({ user_id: p.id, chat_id: chat, linked_at: AGORA }),
    await db.from("price_monitors").insert({
      user_id: p.id,
      kind: "dates",
      origin: "SDU",
      destination: "CGH",
      rule: {
        kind: "dates",
        ranges: [{ start: DIA_DO_VOO, end: DIA_DO_VOO, from: "06:00", to: "10:00" }],
      },
      target_cents: 25000,
      provider: "travelpayouts",
      frequency: "daily",
      active: true,
      next_check_at: AGORA,
    }),
  ];
  for (const g of gravacoes) expect(g.error).toBeNull();
}

beforeAll(async () => {
  instalarRedeFalsa({
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.travelpayouts.com": travelpayoutsFalso,
  });
  ana = await novaPessoa("onibus-preco-ana");
  bruno = await novaPessoa("onibus-preco-bruno");
  await preparar(ana, CHAT.ana);
  await preparar(bruno, CHAT.bruno);

  // Ônibus da Ana na véspera à noite (09/03, 22:50), SDU → CGH: chega na manhã do dia 10.
  const db = admin();
  const b = await db
    .from("bookings")
    .insert({ user_id: ana.id, locator: "TESTE1", airline: "BUS", seller: "Viação Fictícia" })
    .select("id")
    .single();
  expect(b.error).toBeNull();
  const f = await db.from("flights").insert({
    booking_id: b.data!.id,
    user_id: ana.id,
    airline: "BUS",
    origin: "SDU",
    destination: "CGH",
    origin_place: "Leblon",
    destination_place: "Barra Funda",
    departs_at: "2027-03-10T01:50:00Z",
  });
  expect(f.error).toBeNull();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of [ana, bruno]) if (p) await admin().auth.admin.deleteUser(p.id);
});

function avisoDePreco(chat: number) {
  return rede
    .para("api.telegram.org")
    .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
    .filter((m) => m.chat_id === chat && m.text.startsWith("Preço SDU → CGH"));
}

describe("aviso de preço em dia de ônibus", () => {
  it("C12 — Voo barato em dia de ônibus", async () => {
    await runTick({ now: AGORA, recordTick: false });
    await runTick({ now: "2027-03-01T15:10:00Z", recordTick: false });

    const daAna = avisoDePreco(CHAT.ana);
    expect(daAna).toHaveLength(1);
    expect(daAna[0].text).toMatch(/R\$\s240,00/);
    expect(daAna[0].text).toContain(FRASE);

    const doBruno = avisoDePreco(CHAT.bruno);
    expect(doBruno).toHaveLength(1);
    expect(doBruno[0].text).toMatch(/R\$\s240,00/);
    expect(doBruno[0].text).not.toContain("ônibus");
  });

  it("ônibus não gera aviso de check-in, mesmo perto da partida", async () => {
    // 5 horas antes do ônibus: um voo teria o lembrete de check-in de 24h.
    await runTick({ now: "2027-03-09T20:50:00Z", recordTick: false });
    const checkin = rede
      .para("api.telegram.org")
      .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
      .filter((m) => m.chat_id === CHAT.ana && /check-in/i.test(m.text));
    expect(checkin).toEqual([]);
  });
});
