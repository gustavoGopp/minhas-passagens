// "Comprei, mas não vou usar": a ação da tela da passagem contra o Supabase local.
import { afterAll, describe, expect, it, vi } from "vitest";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return { getCurrentUser: async () => usuarioDaSessao() };
});

const { semUsoAction } = await import("@/app/(app)/app/passagens/actions");

const pessoas: PessoaTeste[] = [];
afterAll(async () => {
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});
async function pessoa() {
  const p = await novaPessoa("nao-uso");
  pessoas.push(p);
  entrarComo(p);
  return p;
}
const DIA = 86_400_000;
/** Uma passagem com um trecho por item: daqui a tantos dias, e o passageiro. */
async function passagem(p: PessoaTeste, trechos: [number, string][]) {
  const b = await admin()
    .from("bookings")
    .insert({ user_id: p.id, locator: "TESTE1", airline: "AD" })
    .select("id")
    .single();
  const agora = Math.floor(Date.now() / 1000) * 1000;
  const f = await admin()
    .from("flights")
    .insert(
      trechos.map(([dias, passenger]) => ({
        booking_id: b.data!.id,
        user_id: p.id,
        airline: "AD",
        origin: "CGH",
        destination: "SDU",
        departs_at: new Date(agora + dias * DIA).toISOString(),
        passenger,
      })),
    )
    .select("id");
  expect(f.error).toBeNull();
  return f.data!.map((x) => x.id as string);
}
const marcar = (flight_id: string, sem_uso: string) => {
  const f = new FormData();
  f.append("flight_id", flight_id);
  f.append("sem_uso", sem_uso);
  return semUsoAction(f);
};
const situacao = async (ids: string[]) => {
  const { data } = await admin().from("flights").select("id, sem_uso").in("id", ids);
  return ids.map((id) => data?.find((f) => f.id === id)?.sem_uso);
};

describe("Não vou usar", () => {
  it("marca os passageiros do mesmo voo, não o outro trecho, e volta atrás", async () => {
    const p = await pessoa();
    const ids = await passagem(p, [
      [5, "Ana"],
      [5, "Bia"],
      [9, "Ana"],
    ]);
    await marcar(ids[0], "nao_viajo");
    expect(await situacao(ids)).toEqual(["nao_viajo", "nao_viajo", null]);
    await marcar(ids[1], "outro_jeito");
    expect(await situacao(ids)).toEqual(["outro_jeito", "outro_jeito", null]);
    await marcar(ids[0], "");
    expect(await situacao(ids)).toEqual([null, null, null]);
  });
  it("voo que já saiu fica como está", async () => {
    const ids = await passagem(await pessoa(), [[-1, "Ana"]]);
    await marcar(ids[0], "nao_viajo");
    expect(await situacao(ids)).toEqual([null]);
  });
  it("uma pessoa não marca o voo de outra, e o banco recusa valor desconhecido", async () => {
    const ids = await passagem(await pessoa(), [[5, "Ana"]]);
    await pessoa();
    await marcar(ids[0], "nao_viajo");
    expect(await situacao(ids)).toEqual([null]);
    await expect(marcar(ids[0], "talvez")).rejects.toThrow();
    const { error } = await admin().from("flights").update({ sem_uso: "x" }).eq("id", ids[0]);
    expect(error?.code).toBe("23514");
  });
});
