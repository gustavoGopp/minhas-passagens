// Sétima entrega: as ações "Não viajo" e "Desfazer", contra o Supabase local.
import { afterAll, describe, expect, it, vi } from "vitest";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return { getCurrentUser: async () => usuarioDaSessao() };
});

const { marcarSemViagemAction, desfazerSemViagemAction } =
  await import("@/app/(app)/app/semanas/actions");

const pessoas: PessoaTeste[] = [];
afterAll(async () => {
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});
async function pessoa() {
  const p = await novaPessoa("nao-viajo");
  pessoas.push(p);
  entrarComo(p);
  return p;
}
function form(campos: [string, string][]) {
  const f = new FormData();
  for (const [k, v] of campos) f.append(k, v);
  return f;
}
const trecho = (de: string, para: string, dia: string): [string, string][] => [
  ["de", de],
  ["para", para],
  ["dia", dia],
];
const IDA = trecho("São Paulo", "Rio de Janeiro", "2027-01-14");
const VOLTA = trecho("Rio de Janeiro", "São Paulo", "2027-01-17");
async function marcas(p: PessoaTeste) {
  const { data, error } = await admin()
    .from("trechos_sem_viagem")
    .select("id, de, dia")
    .eq("user_id", p.id)
    .order("dia");
  expect(error).toBeNull();
  return data ?? [];
}

describe("Não viajo", () => {
  it("marca os dois trechos, repetir não duplica, e desfazer apaga só o pedido", async () => {
    const p = await pessoa();
    await marcarSemViagemAction(form([...IDA, ...VOLTA]));
    await marcarSemViagemAction(form(IDA));
    const [ida, volta] = await marcas(p);
    expect([ida.dia, volta.dia]).toEqual(["2027-01-14", "2027-01-17"]);
    expect(await marcas(p)).toHaveLength(2);
    await desfazerSemViagemAction(form([["id", ida.id]]));
    expect((await marcas(p)).map((m) => m.id)).toEqual([volta.id]);
  });

  it("marcar de novo só a volta solta a marca da ida que já foi comprada", async () => {
    const p = await pessoa();
    await marcarSemViagemAction(form([...IDA, ...VOLTA]));
    const [ida] = await marcas(p);
    await marcarSemViagemAction(form([...VOLTA, ["soltar", ida.id]]));
    expect((await marcas(p)).map((m) => m.dia)).toEqual(["2027-01-17"]);
  });

  it("uma pessoa não desfaz nem solta a marca de outra", async () => {
    const ana = await pessoa();
    await marcarSemViagemAction(form(IDA));
    const [daAna] = await marcas(ana);
    await pessoa();
    await desfazerSemViagemAction(form([["id", daAna.id]]));
    await marcarSemViagemAction(form([...VOLTA, ["soltar", daAna.id]]));
    expect(await marcas(ana)).toEqual([daAna]);
  });

  it("recusa dia que não existe, cidade vazia e pedido sem trecho; nada é gravado", async () => {
    const p = await pessoa();
    for (const ruim of [
      trecho("São Paulo", "Rio de Janeiro", "2027-02-30"),
      trecho("", "X", "2027-01-14"),
      [],
    ])
      await expect(marcarSemViagemAction(form(ruim))).rejects.toThrow();
    expect(await marcas(p)).toEqual([]);
  });
});
