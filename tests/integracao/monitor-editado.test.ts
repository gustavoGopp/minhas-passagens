// Trocar a rota ou os horários de um monitor zera a última checagem: o que ela viu era de
// outra busca, e "Compras da semana" diria "nada para comprar" sem ter olhado.
import { afterAll, expect, it, vi } from "vitest";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});

const { saveMonitor } = await import("@/lib/prices/repo");
const { monitorInputSchema } = await import("@/lib/prices/schema");

let ana: PessoaTeste | undefined;
afterAll(async () => {
  if (ana) await admin().auth.admin.deleteUser(ana.id);
});

const entrada = (over: object = {}) =>
  monitorInputSchema.parse({
    name: "Volta",
    kind: "weekly",
    origin: "CGH",
    destination: "SDU",
    rule: { kind: "weekly", slots: [{ weekday: 4, from: "18:00", to: "21:00" }] },
    horizon_weeks: 20,
    target_cents: 25000,
    margin_cents: 1000,
    margin_pct: null,
    airlines: [],
    allow_connections: false,
    max_duration_min: null,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
    ...over,
  });

it("a rota e os horários novos esperam a próxima checagem; o teto novo, não", async () => {
  ana = await novaPessoa("monitor-editado");
  entrarComo(ana);
  const pessoa = ana.id;
  const id = await saveMonitor(pessoa, entrada(), "America/Sao_Paulo");
  const checar = async () => {
    const r = await admin()
      .from("price_monitors")
      .update({ last_checked_at: "2027-03-07T10:00:00Z" })
      .eq("id", id);
    expect(r.error).toBeNull();
  };
  const depoisDeSalvar = async (over: object) => {
    await checar();
    await saveMonitor(pessoa, entrada(over), "America/Sao_Paulo", id);
    const { data } = await admin()
      .from("price_monitors")
      .select("last_checked_at")
      .eq("id", id)
      .single();
    return data!.last_checked_at as string | null;
  };
  expect(await depoisDeSalvar({ target_cents: 20000 })).not.toBeNull();
  expect(await depoisDeSalvar({ origin: "GRU" })).toBeNull();
  const slots = [{ weekday: 5, from: "08:00", to: "13:00" }];
  expect(await depoisDeSalvar({ origin: "GRU", rule: { kind: "weekly", slots } })).toBeNull();
});
