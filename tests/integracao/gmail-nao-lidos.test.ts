// E-mail que o app não conseguiu ler aparece em Importar, para não sumir sem aviso, e sai da
// lista quando a pessoa diz que já conferiu. No banco de verdade: cada um só vê e mexe nos seus.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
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

const { jaConferiEmailAction } = await import("@/app/(app)/app/passagens/importar/actions");
const { emailsNaoLidos } = await import("@/lib/mail/nao-lidos");

let ana: PessoaTeste;
let bia: PessoaTeste;
let n = 0;

beforeAll(async () => {
  [ana, bia] = [await novaPessoa("naolidos-ana"), await novaPessoa("naolidos-bia")];
});
beforeEach(async () => {
  entrarComo(ana);
  expect(
    (await admin().from("mail_messages").delete().in("user_id", [ana.id, bia.id])).error,
  ).toBeNull();
});
afterAll(async () => {
  for (const p of [ana, bia]) if (p) await admin().auth.admin.deleteUser(p.id);
});

async function email(status: string, recebido: string | null, quem = ana) {
  const { data, error } = await admin()
    .from("mail_messages")
    .insert({
      user_id: quem.id,
      provider_message_id: `naolido-${++n}`,
      sender_domain: "agencia.example.com",
      received_at: recebido,
      status,
      error: status === "error" ? "motivo técnico" : null,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}
const situacao = async (id: string) =>
  (await admin().from("mail_messages").select("status").eq("id", id).single()).data?.status;
const clicar = (id: string) => {
  const f = new FormData();
  f.append("id", id);
  return jaConferiEmailAction(f);
};

it("mostra só os que deram erro, do mais novo para o mais antigo, e só os da pessoa", async () => {
  const semData = await email("error", null);
  const velho = await email("error", "2026-11-01T10:00:00Z");
  const novo = await email("error", "2026-12-01T10:00:00Z");
  for (const outro of ["listed", "skipped", "candidate", "processing", "extracted", "not_booking"])
    await email(outro, "2026-12-02T10:00:00Z");
  await email("error", "2026-12-03T10:00:00Z", bia);
  const { emails: lista, total } = await emailsNaoLidos(ana.id);
  expect(total).toBe(3);
  expect(lista.map((e) => e.id)).toEqual([novo, velho, semData]);
  expect(lista[0]).toEqual({
    id: novo,
    messageId: expect.stringMatching(/^naolido-/),
    remetente: "agencia.example.com",
    recebidoEm: expect.stringContaining("2026-12-01"),
  });
});

it("'Já conferi' tira só aquele e-mail; o de outra pessoa e o que não deu erro ficam", async () => {
  const meu = await email("error", "2026-12-01T10:00:00Z");
  const outroMeu = await email("error", "2026-12-02T10:00:00Z");
  const naFila = await email("candidate", "2026-12-02T10:00:00Z");
  const daBia = await email("error", "2026-12-01T10:00:00Z", bia);
  for (const id of [meu, naFila, daBia]) await clicar(id);
  expect(await situacao(meu)).toBe("skipped");
  expect(await situacao(outroMeu)).toBe("error");
  expect(await situacao(naFila)).toBe("candidate");
  expect(await situacao(daBia)).toBe("error");
});

it("com muitos, mostra os 50 mais novos e diz quantos são ao todo", async () => {
  const linhas = Array.from({ length: 53 }, (_, i) => ({
    user_id: ana.id,
    provider_message_id: `naolido-muitos-${i}`,
    received_at: new Date(Date.UTC(2026, 10, 1, i)).toISOString(),
    status: "error",
  }));
  expect((await admin().from("mail_messages").insert(linhas)).error).toBeNull();
  const { emails, total } = await emailsNaoLidos(ana.id);
  expect([emails.length, total]).toEqual([50, 53]);
  expect(emails[0].messageId).toBe("naolido-muitos-52");
});
