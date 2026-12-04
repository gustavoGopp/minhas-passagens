// Fluxo da issue 115 (tabela aprovada pelo dono em 03/12): a passagem de exemplo JÁ está
// cadastrada (ida SDU→CGH 14/12 07:00, volta CGH→SDU 17/12 19:00, R$ 800, código ABC123)
// e chega um e-mail. O que se confere aqui é o que fica gravado no banco depois de
// "Importar marcadas": o e-mail só mexe nos trechos que cita.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { draftSchema, emptyDraft, rowsFromDraft, type BookingDraft } from "@/lib/trips/draft";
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
const { createTrip, listTrips, ultimasMudancas } = await import("@/lib/trips/repo");
const { decideCandidates } = await import("@/lib/mail/dedupe");
const { candidatosPendentes } = await import("@/lib/mail/importacao");

let dora: PessoaTeste;
let passagem: string;
let n = 0;

type Trecho = [string, string, string];
const IDA: Trecho = ["SDU", "CGH", "2026-12-14T07:00"];
const VOLTA: Trecho = ["CGH", "SDU", "2026-12-17T19:00"];

function rascunho(campos: Partial<BookingDraft>, trechos: Trecho[]): BookingDraft {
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

/** Grava o e-mail lido e manda importar a linha dele, como se o dono a tivesse marcado. */
// O e-mail chega DEPOIS da última mudança da passagem (uma hora à frente de agora).
const DEPOIS = new Date(Date.now() + 3_600_000).toISOString();
const ddmmaaaa = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

async function chegaEImporta(draft: BookingDraft, recebidoEm = DEPOIS) {
  const db = admin();
  const m = await db
    .from("mail_messages")
    .insert({ user_id: dora.id, provider_message_id: `msg-115-${++n}` })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  const c = await db
    .from("import_candidates")
    .insert({
      user_id: dora.id,
      message_id: m.data!.id,
      received_at: recebidoEm,
      draft,
    })
    .select("id")
    .single();
  expect(c.error).toBeNull();
  const form = new FormData();
  form.append("candidate", c.data!.id as string);
  return importCandidatesAction({}, form);
}

async function gravado() {
  const db = admin();
  const b = await db
    .from("bookings")
    .select("locator, amount_cents, purchased_on, status, notes")
    .eq("user_id", dora.id);
  const f = await db
    .from("flights")
    .select("id, origin, departs_at")
    .eq("user_id", dora.id)
    .order("departs_at");
  return { passagens: b.data ?? [], voos: f.data ?? [] };
}

beforeAll(async () => {
  dora = await novaPessoa("cadastrada-dora");
  entrarComo(dora);
});

beforeEach(async () => {
  const db = admin();
  await db.from("import_candidates").delete().eq("user_id", dora.id);
  await db.from("bookings").delete().eq("user_id", dora.id);
  const compra = rascunho({ locator: "ABC123", amount: "800,00", purchased_on: "2026-11-01" }, [
    IDA,
    VOLTA,
  ]);
  passagem = await createTrip(dora.id, rowsFromDraft(draftSchema.parse(compra)));
});

afterAll(async () => {
  if (dora) await admin().auth.admin.deleteUser(dora.id);
});

describe("importar um e-mail de passagem já cadastrada", () => {
  it("tabela 115, linha 1: lembrete de check-in só da ida → nada muda; a VOLTA não é apagada", async () => {
    const antes = await gravado();
    const r = await chegaEImporta(rascunho({ locator: "ABC123" }, [IDA]));
    expect(r).toMatchObject({ imported: 0, updated: 0, cancelled: 0, errors: [] });
    expect(await gravado()).toEqual(antes);
    expect(antes.voos).toHaveLength(2);
  });

  it("tabela 115, linha 3: remarcação que cita só a ida, 09:00 → a ida muda no mesmo voo; a volta e o valor continuam", async () => {
    const antes = await gravado();
    const r = await chegaEImporta(
      rascunho({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"]]),
    );
    expect(r).toMatchObject({ updated: 1, errors: [] });
    const depois = await gravado();
    expect(depois.passagens).toEqual(antes.passagens);
    expect(depois.voos).toEqual([
      { id: antes.voos[0].id, origin: "SDU", departs_at: "2026-12-14T12:00:00+00:00" },
      antes.voos[1],
    ]);
  });

  it("tabela 115, linha 5: cancelamento que cita só a volta, confirmado pelo dono → a volta sai com nota; a passagem continua ativa, com a ida", async () => {
    const antes = await gravado();
    const r = await chegaEImporta(rascunho({ locator: "ABC123", status: "cancelled" }, [VOLTA]));
    expect(r).toMatchObject({ updated: 1, cancelled: 0, errors: [] });
    const depois = await gravado();
    expect(depois.passagens).toMatchObject([
      { locator: "ABC123", amount_cents: 80000, purchased_on: "2026-11-01", status: "active" },
    ]);
    expect(depois.passagens[0].notes).toContain(
      `Trecho CGH → SDU de 17/12/2026 cancelado pelo e-mail de ${ddmmaaaa(DEPOIS)}.`,
    );
    expect(depois.voos).toEqual([antes.voos[0]]);
  });

  it("passagem marcada pelo dono como 'remarcada' + remarcação do mesmo código → a ida muda e a marca continua", async () => {
    const db = admin();
    await db.from("bookings").update({ status: "rebooked" }).eq("id", passagem);
    const r = await chegaEImporta(
      rascunho({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"]]),
    );
    expect(r).toMatchObject({ updated: 1, errors: [] });
    const depois = await gravado();
    expect(depois.passagens).toMatchObject([{ status: "rebooked", amount_cents: 80000 }]);
    expect(depois.voos.map((v) => v.departs_at)).toEqual([
      "2026-12-14T12:00:00+00:00",
      "2026-12-17T22:00:00+00:00",
    ]);
  });

  it("linha aprovada em 04/12: e-mail mais ANTIGO que a última mudança da passagem → a tela o traz desmarcado, com aviso", async () => {
    const db = admin();
    const m = await db
      .from("mail_messages")
      .insert({ user_id: dora.id, provider_message_id: `msg-115-${++n}` })
      .select("id")
      .single();
    expect(m.error).toBeNull();
    // E-mail de compra antigo (01/11), lido só agora: a passagem foi gravada depois dele.
    const c = await db.from("import_candidates").insert({
      user_id: dora.id,
      message_id: m.data!.id,
      received_at: "2026-11-01T10:00:00Z",
      draft: rascunho({ locator: "ABC123" }, [["SDU", "CGH", "2026-12-14T09:00"]]),
    });
    expect(c.error).toBeNull();
    const [trips, alteradaEm, candidates] = await Promise.all([
      listTrips(dora.id),
      ultimasMudancas(dora.id),
      candidatosPendentes(dora.id),
    ]);
    expect(alteradaEm.has(passagem)).toBe(true);
    expect(decideCandidates({ candidates, ...trips, alteradaEm })).toMatchObject([
      {
        kind: "update",
        bookingId: passagem,
        desmarcada: true,
        aviso: "E-mail mais antigo que a última mudança desta passagem: confira antes de aplicar.",
      },
    ]);
    // Sem a data da última mudança, a mesma linha viria marcada.
    expect(decideCandidates({ candidates, ...trips })[0].desmarcada).toBeUndefined();
  });

  it("cancelamento com o mesmo código que cita os dois trechos → a passagem fica cancelada, com os dois trechos", async () => {
    const antes = await gravado();
    const r = await chegaEImporta(
      rascunho({ locator: "ABC123", status: "cancelled" }, [IDA, VOLTA]),
    );
    expect(r).toMatchObject({ cancelled: 1, errors: [] });
    const depois = await gravado();
    expect(depois.passagens).toMatchObject([{ status: "cancelled", amount_cents: 80000 }]);
    expect(depois.voos).toEqual(antes.voos);
    expect(passagem).toBeTruthy();
  });
});
