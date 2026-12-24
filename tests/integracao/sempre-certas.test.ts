// Quinta entrega, no banco de verdade: a mudança em passagem sem código é gravada quando a
// pessoa confirma; "Limpar as que já passaram" só tira as passadas; o voucher vira um crédito,
// uma vez só. As regras estão em src/lib/mail/sempre-certas.test.ts e voucher.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const { dismissPendingAction, importCandidatesAction, limparPassadasAction } =
  await import("@/app/(app)/app/passagens/importar/actions");
const { descartarVoucherAction, guardarVoucherAction } =
  await import("@/app/(app)/app/creditos/actions");
const { vouchersPendentes } = await import("@/lib/mail/vouchers-repo");
const { listCredits } = await import("@/lib/trips/credits-repo");
const { importadasApagadas } = await import("@/lib/mail/importacao");

let ana: PessoaTeste;
let bia: PessoaTeste;
let n = 0;

beforeAll(async () => {
  [ana, bia] = [await novaPessoa("certas-ana"), await novaPessoa("certas-bia")];
});
beforeEach(async () => {
  entrarComo(ana);
  for (const t of ["import_candidates", "refunds_credits", "bookings"])
    expect((await admin().from(t).delete().in("user_id", [ana.id, bia.id])).error).toBeNull();
});
afterAll(async () => {
  for (const p of [ana, bia]) if (p) await admin().auth.admin.deleteUser(p.id);
});

const emDias = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();

async function pendente(draft: unknown, { quem = ana, classe = "confirmation", dias = 0 } = {}) {
  const m = await admin()
    .from("mail_messages")
    .insert({ user_id: quem.id, provider_message_id: `certas-${++n}`, class: classe })
    .select("id")
    .single();
  expect(m.error).toBeNull();
  const c = await admin()
    .from("import_candidates")
    .insert({ user_id: quem.id, message_id: m.data!.id, received_at: emDias(dias), draft })
    .select("id")
    .single();
  expect(c.error).toBeNull();
  return c.data!.id as string;
}
const rascunho = (partida: string, campos: Partial<BookingDraft> = {}): BookingDraft => ({
  ...emptyDraft(),
  source: "email",
  airline: "AD",
  ...campos,
  legs: [
    {
      airline: "AD",
      flight_number: "",
      origin: "SDU",
      destination: "CGH",
      departure_local: partida,
      arrival_local: "",
      passenger: "",
    },
  ],
});
const situacao = async (id: string) =>
  (await admin().from("import_candidates").select("status").eq("id", id).single()).data?.status;
const formulario = (campo: string, ...valores: string[]) => {
  const f = new FormData();
  for (const v of valores) f.append(campo, v);
  return f;
};
const VOUCHER = {
  companhia: "Azul",
  numero: "100000000000000001",
  valorCents: 20000,
  emitidoEm: "2026-12-14",
  validade: emDias(80).slice(0, 10),
  reserva: "TESTE1",
};

it("regra 1: confirmar a mudança troca o horário no mesmo voo e guarda o código; o valor fica", async () => {
  const dia = emDias(20).slice(0, 10);
  const b = await admin()
    .from("bookings")
    .insert({ user_id: ana.id, airline: "AD", channel: "agency", amount_cents: 17583 })
    .select("id")
    .single();
  const f = await admin()
    .from("flights")
    .insert({
      booking_id: b.data!.id,
      user_id: ana.id,
      airline: "AD",
      origin: "SDU",
      destination: "CGH",
      departs_at: `${dia}T06:35:00-03:00`,
    })
    .select("id")
    .single();
  const id = await pendente(rascunho(`${dia}T12:55`, { locator: "TESTE1", amount: "200,00" }), {
    classe: "change",
  });
  const r = await importCandidatesAction({}, formulario("candidate", id));
  expect(r).toMatchObject({ updated: 1, imported: 0, errors: [] });
  const passagens = await admin()
    .from("bookings")
    .select("id, locator, amount_cents, flights(id, departs_at)")
    .eq("user_id", ana.id);
  expect(passagens.data).toEqual([
    {
      id: b.data!.id,
      locator: "TESTE1",
      amount_cents: 17583,
      flights: [{ id: f.data!.id, departs_at: `${dia}T15:55:00+00:00` }],
    },
  ]);
});

describe("regra 3: limpar as que já passaram", () => {
  it("só as passadas que a tela mostrava saem; futuras, vouchers e as de outra pessoa ficam", async () => {
    const velho = rascunho(`${emDias(-30).slice(0, 10)}T07:00`);
    const passada = await pendente(velho, { dias: -40 });
    const chegouDepois = await pendente({ ...velho, locator: "TESTE2" }, { dias: -40 });
    const futura = await pendente(rascunho(`${emDias(30).slice(0, 10)}T07:00`));
    const voucher = await pendente({ voucher: VOUCHER });
    const daBia = await pendente(velho, { quem: bia, dias: -40 });
    await limparPassadasAction(formulario("passada", passada, futura, voucher, daBia));
    expect(await situacao(passada)).toBe("dismissed");
    for (const id of [chegouDepois, futura, voucher, daBia])
      expect(await situacao(id)).toBe("pending");
  });

  it("'Descartar todas' continua tirando as passagens, mas não o voucher", async () => {
    const futura = await pendente(rascunho(`${emDias(30).slice(0, 10)}T07:00`));
    const voucher = await pendente({ voucher: VOUCHER });
    await dismissPendingAction();
    expect(await situacao(futura)).toBe("dismissed");
    expect(await situacao(voucher)).toBe("pending");
  });
});

describe("regra 4: voucher em Créditos", () => {
  it("espera a confirmação; dois cliques ao mesmo tempo criam um crédito só", async () => {
    const id = await pendente({ voucher: VOUCHER });
    expect(await vouchersPendentes(ana.id, [])).toMatchObject([{ id, voucher: VOUCHER }]);
    expect(await listCredits(ana.id)).toEqual([]);
    await Promise.all([
      guardarVoucherAction(formulario("id", id)),
      guardarVoucherAction(formulario("id", id)),
    ]);
    const creditos = await listCredits(ana.id);
    expect(creditos).toMatchObject([
      {
        kind: "credit",
        provider: "Azul",
        amount_cents: 20000,
        remaining_cents: 20000,
        currency: "BRL",
        issued_on: "2026-12-14",
        expires_on: VOUCHER.validade,
        booking_id: null,
        notes: "Voucher 100000000000000001, da reserva TESTE1.",
      },
    ]);
    expect(await vouchersPendentes(ana.id, creditos)).toEqual([]);
    // Não vira "passagem apagada" em Conferir.
    expect(await importadasApagadas(ana.id)).toEqual([]);
  });

  it("descartar não cria crédito; ninguém mexe no voucher de outra pessoa", async () => {
    const meu = await pendente({ voucher: VOUCHER });
    const daBia = await pendente({ voucher: VOUCHER }, { quem: bia });
    await descartarVoucherAction(formulario("id", meu));
    await guardarVoucherAction(formulario("id", daBia));
    await descartarVoucherAction(formulario("id", daBia));
    expect(await situacao(meu)).toBe("dismissed");
    expect(await situacao(daBia)).toBe("pending");
    expect(await listCredits(ana.id)).toEqual([]);
  });

  it("uma passagem encontrada não pode ser tomada como voucher", async () => {
    const id = await pendente(rascunho(`${emDias(30).slice(0, 10)}T07:00`));
    await guardarVoucherAction(formulario("id", id));
    expect(await situacao(id)).toBe("pending");
  });
});
