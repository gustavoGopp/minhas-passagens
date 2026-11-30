// Fluxo: passagens de ônibus coladas em lista (colarOnibusAction), gravadas de
// verdade no Postgres com as regras de acesso da pessoa logada.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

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

const { colarOnibusAction } = await import("@/app/(app)/app/passagens/actions");

let ana: PessoaTeste;
let bruno: PessoaTeste;

beforeAll(async () => {
  ana = await novaPessoa("onibus-ana");
  bruno = await novaPessoa("onibus-bruno");
});

afterAll(async () => {
  for (const p of [ana, bruno]) if (p) await admin().auth.admin.deleteUser(p.id);
});

// Datas sempre no futuro: daqui a dois anos.
const ANO = new Date().getUTCFullYear() + 2;
const LISTA = [
  `14/01/${ANO} 22:50 | CGH > SDU | Barra Funda > Leblon | TESTE1 | Viação Fictícia`,
  `17/01/${ANO} 22:50 | SDU > CGH | Leblon > Monumento às Bandeiras | TESTE2 | Viação Fictícia`,
].join("\n");

function formulario(lista: string) {
  const f = new FormData();
  f.set("lista", lista);
  return f;
}

async function trechosDe(p: PessoaTeste) {
  const { data, error } = await admin()
    .from("flights")
    .select("airline, origin, destination, origin_place, destination_place, departs_at, user_id")
    .eq("user_id", p.id)
    .order("departs_at");
  expect(error).toBeNull();
  return data ?? [];
}

describe("colar lista de ônibus", () => {
  it("Ana cola duas linhas: duas passagens de ônibus, com os pontos de embarque", async () => {
    entrarComo(ana);
    const r = await colarOnibusAction({}, formulario(LISTA));
    expect(r).toEqual({ gravadas: 2, jaExistiam: 0 });
    expect(await trechosDe(ana)).toEqual([
      {
        airline: "BUS",
        origin: "CGH",
        destination: "SDU",
        origin_place: "Barra Funda",
        destination_place: "Leblon",
        departs_at: `${ANO}-01-15T01:50:00+00:00`,
        user_id: ana.id,
      },
      {
        airline: "BUS",
        origin: "SDU",
        destination: "CGH",
        origin_place: "Leblon",
        destination_place: "Monumento às Bandeiras",
        departs_at: `${ANO}-01-18T01:50:00+00:00`,
        user_id: ana.id,
      },
    ]);
    const reservas = await admin()
      .from("bookings")
      .select("locator, airline, seller, source, amount_cents")
      .eq("user_id", ana.id)
      .order("locator");
    expect(reservas.data).toEqual([
      {
        locator: "TESTE1",
        airline: "BUS",
        seller: "Viação Fictícia",
        source: "text",
        amount_cents: null,
      },
      {
        locator: "TESTE2",
        airline: "BUS",
        seller: "Viação Fictícia",
        source: "text",
        amount_cents: null,
      },
    ]);
  });

  it("colar a mesma lista de novo não duplica; uma linha nova entra sozinha", async () => {
    entrarComo(ana);
    const nova = `21/01/${ANO} 22:50 | CGH > SDU | Barra Funda > Leblon | TESTE3`;
    const r = await colarOnibusAction({}, formulario(`${LISTA}\n${nova}`));
    expect(r).toEqual({ gravadas: 1, jaExistiam: 2 });
    expect(await trechosDe(ana)).toHaveLength(3);
  });

  it("uma linha errada recusa a lista inteira, com o número da linha; nada é gravado", async () => {
    entrarComo(ana);
    const r = await colarOnibusAction(
      {},
      formulario(
        `24/01/${ANO} 23:00 | SDU > CGH | Leblon > Barra Funda\n31/02/${ANO} 23:00 | SDU > CGH | A > B`,
      ),
    );
    expect(r.gravadas).toBeUndefined();
    expect(r.erros).toEqual([{ linha: 2, mensagem: "Esta data não existe" }]);
    expect(await trechosDe(ana)).toHaveLength(3);
  });

  it("Bruno não ganha nada da lista de Ana, e a mesma viagem dele é gravada à parte", async () => {
    expect(await trechosDe(bruno)).toEqual([]);
    entrarComo(bruno);
    const r = await colarOnibusAction({}, formulario(LISTA));
    expect(r).toEqual({ gravadas: 2, jaExistiam: 0 });
    expect(await trechosDe(bruno)).toHaveLength(2);
    expect(await trechosDe(ana)).toHaveLength(3);
  });

  it("ônibus cancelado não impede gravar de novo a mesma viagem", async () => {
    const db = admin();
    const cancelada = await db
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("user_id", ana.id)
      .eq("locator", "TESTE1");
    expect(cancelada.error).toBeNull();
    entrarComo(ana);
    const r = await colarOnibusAction({}, formulario(LISTA));
    expect(r).toEqual({ gravadas: 1, jaExistiam: 1 });
    expect(await trechosDe(ana)).toHaveLength(4);
  });
});
