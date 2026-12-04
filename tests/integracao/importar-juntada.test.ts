// Fluxo da issue 114 (tabela aprovada pelo dono em 03/12, linha 1): a mesma leitura do
// Gmail achou a compra (ida e volta, R$ 800) e o lembrete de check-in da ida. Ao
// importar a linha marcada, entra UMA passagem com ida, volta, valor e a data da compra,
// e os dois e-mails saem da lista de pendentes.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDraft, type BookingDraft } from "@/lib/trips/draft";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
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

const { importCandidatesAction } = await import("@/app/(app)/app/passagens/importar/actions");
const { decideCandidates } = await import("@/lib/mail/dedupe");
const { candidatosPendentes } = await import("@/lib/mail/importacao");

let caio: PessoaTeste;

function rascunho(campos: Partial<BookingDraft>, trechos: [string, string, string][]) {
  return {
    ...emptyDraft(),
    source: "email" as const,
    airline: "G3",
    ...campos,
    legs: trechos.map(([origin, destination, departure_local]) => ({
      airline: "G3",
      flight_number: "",
      origin,
      destination,
      departure_local,
      arrival_local: "",
      passenger: "",
    })),
  };
}

async function candidato(mensagem: string, recebidoEm: string, draft: BookingDraft) {
  const db = admin();
  const m = await db
    .from("mail_messages")
    .insert({ user_id: caio.id, provider_message_id: mensagem })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  const c = await db
    .from("import_candidates")
    .insert({ user_id: caio.id, message_id: m.data!.id, received_at: recebidoEm, draft })
    .select("id")
    .single();
  expect(c.error).toBeNull();
  return c.data!.id as string;
}

beforeAll(async () => {
  caio = await novaPessoa("juntada-caio");
  entrarComo(caio);
});

afterAll(async () => {
  if (caio) await admin().auth.admin.deleteUser(caio.id);
});

describe("importar a passagem juntada de vários e-mails", () => {
  it("tabela 114, linha 1: compra + lembrete da ida → uma passagem com ida, volta, R$ 800 e a data da compra", async () => {
    const compra = await candidato(
      "msg-compra",
      "2026-11-01T10:00:00Z",
      rascunho({ locator: "ABC123", amount: "800,00", purchased_on: "2026-11-01" }, [
        ["SDU", "CGH", "2026-12-14T07:00"],
        ["CGH", "SDU", "2026-12-17T19:00"],
      ]),
    );
    const lembrete = await candidato(
      "msg-lembrete",
      "2026-12-12T08:00:00Z",
      rascunho({ locator: "ABC123", purchased_on: "2026-12-12" }, [
        ["SDU", "CGH", "2026-12-14T07:00"],
      ]),
    );

    // A tela marca só o que não é "já cadastrada": é isso que o dono envia.
    const decisoes = decideCandidates({
      candidates: await candidatosPendentes(caio.id),
      bookings: [],
      flights: [],
    });
    const marcadas = decisoes.filter((d) => d.kind !== "duplicate").map((d) => d.id);
    expect(marcadas).toEqual([lembrete]);

    const form = new FormData();
    for (const id of marcadas) form.append("candidate", id);
    const r = await importCandidatesAction({}, form);
    expect(r).toMatchObject({ imported: 1, errors: [] });

    const db = admin();
    const passagens = await db
      .from("bookings")
      .select("id, locator, amount_cents, purchased_on, status")
      .eq("user_id", caio.id);
    expect(passagens.data).toMatchObject([
      { locator: "ABC123", amount_cents: 80000, purchased_on: "2026-11-01", status: "active" },
    ]);
    const voos = await db
      .from("flights")
      .select("origin, destination, departs_at")
      .eq("user_id", caio.id)
      .order("departs_at");
    expect(voos.data).toEqual([
      { origin: "SDU", destination: "CGH", departs_at: "2026-12-14T10:00:00+00:00" },
      { origin: "CGH", destination: "SDU", departs_at: "2026-12-17T22:00:00+00:00" },
    ]);

    // Os dois e-mails saem da lista: o que foi importado e o que entrou junto.
    const cands = await db
      .from("import_candidates")
      .select("id, status, booking_id")
      .eq("user_id", caio.id);
    const id = passagens.data![0].id;
    expect(new Map((cands.data ?? []).map((c) => [c.id, [c.status, c.booking_id]]))).toEqual(
      new Map([
        [lembrete, ["imported", id]],
        [compra, ["dismissed", id]],
      ]),
    );
  });

  it("depois de importar, nada fica pendente para virar 'remarcação' na próxima visita", async () => {
    expect(await candidatosPendentes(caio.id)).toEqual([]);
  });
});
