// A aba Pessoas por dentro: criar, mudar, "Já comprei", voltar a olhar e apagar, pelas ações das
// telas (exemplos 1 e 11 aprovados pelo dono em 27/12/2026).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/holidays/dates";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`redirect:${para}`);
  },
}));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { getCurrentUser: async () => ({ id: pessoaDaSessao().id }) };
});

const acoes = await import("@/app/(app)/app/pessoas/actions");
const { listMonitors, saveMonitor } = await import("@/lib/prices/repo");
const { listarBuscas } = await import("@/lib/pessoas/repo");

const hoje = new Date().toISOString().slice(0, 10);
const IDA = addDays(hoje, 40);
const VOLTA = addDays(hoje, 45);
const campos = (m: Record<string, string> = {}) => {
  const fd = new FormData();
  const base = { para: "Mãe", de: "GIG", ate: "Salvador", ida: IDA, volta: VOLTA, varia: "0" };
  for (const [k, v] of Object.entries({ ...base, teto: "450", ...m })) fd.set(k, v);
  return fd;
};
const salvar = (fd: FormData) => acoes.salvarBuscaAction({}, fd);

let ana: PessoaTeste;
beforeAll(async () => {
  ana = await novaPessoa("ana");
  entrarComo(ana);
});
afterAll(async () => {
  await admin().auth.admin.deleteUser(ana.id);
});

describe("a aba Pessoas", () => {
  it("cria a ida e a volta, só na aba, e junta o nome já usado", async () => {
    await expect(salvar(campos())).rejects.toThrow("redirect:/app/pessoas?salvo=1");
    await expect(salvar(campos({ para: "mae", ida: VOLTA, volta: "" }))).rejects.toThrow(
      "redirect:",
    );
    const buscas = await listarBuscas(ana.id);
    expect(buscas.map((b) => `${b.para} ${b.origin}>${b.destination}`)).toEqual([
      "Mãe GIG>SSA",
      "Mãe SSA>GIG",
      "Mãe GIG>SSA",
    ]);
    expect(buscas.every((b) => b.active && b.target_cents === 45000)).toBe(true);
    expect(await listMonitors(ana.id)).toEqual([]);
  });

  it("recusa o que não entende e não grava nada", async () => {
    const antes = (await listarBuscas(ana.id)).length;
    expect((await salvar(campos({ ate: "São Paulo" }))).erro).toContain("mais de um aeroporto");
    expect((await salvar(campos({ teto: "abc" }))).erro).toContain("até quanto pagar");
    expect(await listarBuscas(ana.id)).toHaveLength(antes);
  });

  it("'Já comprei' para a busca; 'Voltar a olhar' liga de novo, sem o preço antigo", async () => {
    const [{ id }] = await listarBuscas(ana.id);
    await admin().from("price_monitors").update({ last_checked_at: new Date() }).eq("id", id);
    const fd = new FormData();
    fd.set("id", id);
    fd.set("comprada", "true");
    await acoes.compradaAction(fd);
    const comprada = (await listarBuscas(ana.id)).find((b) => b.id === id)!;
    expect(comprada).toMatchObject({ active: false, next_check_at: null });
    expect(comprada.comprada_em).not.toBeNull();
    fd.set("comprada", "false");
    await acoes.compradaAction(fd);
    expect((await listarBuscas(ana.id)).find((b) => b.id === id)).toMatchObject({
      active: true,
      comprada_em: null,
      last_checked_at: null,
    });
  });

  it("mudar os dias vira uma busca nova, no mesmo lugar, sem o preço nem o aviso da antiga", async () => {
    const [ida, volta] = await listarBuscas(ana.id);
    const aviso = await admin()
      .from("price_alerts")
      .insert({
        user_id: ana.id,
        monitor_id: ida.id,
        flight_date: IDA,
        departs_local: `${IDA}T13:00`,
        airline: "G3",
        price_cents: 43000,
        signals: ["at_target"],
      });
    expect(aviso.error).toBeNull();
    const novo = addDays(IDA, 3);
    const edicao = { para: "Mamãe", ida: novo, volta: "" };
    await expect(salvar(campos({ ...edicao, id: ida.id }))).rejects.toThrow(
      /^redirect:\/app\/pessoas\/.+\?salvo=1$/,
    );
    const depois = await listarBuscas(ana.id);
    expect(depois).toHaveLength(3);
    expect(depois[0]).toMatchObject({
      para: "Mamãe",
      active: true,
      last_checked_at: null,
      rule: { ranges: [{ start: novo, end: novo }] },
    });
    expect(depois[0].id).not.toBe(ida.id);
    expect(depois[1]).toMatchObject({ id: volta.id, para: "Mãe", rule: volta.rule });
    const fila = await admin().from("price_alerts").select("id").eq("user_id", ana.id);
    expect(fila.data).toEqual([]);

    // Só o teto: é a mesma busca, e o preço visto continua valendo.
    const { id } = depois[0];
    await admin().from("price_monitors").update({ last_checked_at: new Date() }).eq("id", id);
    await expect(salvar(campos({ ...edicao, id, teto: "510" }))).rejects.toThrow("redirect:");
    const [mesma] = await listarBuscas(ana.id);
    expect(mesma).toMatchObject({ id, target_cents: 51000 });
    expect(mesma.last_checked_at).not.toBeNull();
  });

  it("a comprada não se edita: continua comprada", async () => {
    const [, { id }] = await listarBuscas(ana.id);
    await admin()
      .from("price_monitors")
      .update({ active: false, comprada_em: new Date() })
      .eq("id", id);
    expect((await salvar(campos({ id, para: "Mamãe" }))).erro).toContain("já foi comprada");
    expect((await listarBuscas(ana.id))[1]).toMatchObject({ id, para: "Mãe", active: false });
  });

  it("as ações da aba não tocam numa busca de quem usa o app, nem o contrário", async () => {
    const [dela] = await listarBuscas(ana.id);
    const { user_id: _u, id: _i, ...config } = dela;
    const minha = await saveMonitor(
      ana.id,
      { ...config, name: "", airlines: [], kind: "dates" },
      "America/Sao_Paulo",
    );
    const fd = new FormData();
    fd.set("id", minha);
    fd.set("comprada", "true");
    await acoes.compradaAction(fd);
    await expect(acoes.apagarBuscaAction(fd)).rejects.toThrow("redirect:/app/pessoas");
    expect((await salvar(campos({ id: minha }))).erro).toBe("Esta busca não existe mais.");
    expect(await listMonitors(ana.id)).toMatchObject([
      { id: minha, active: true, comprada_em: null, para: null },
    ]);
  });

  it("apagar tira só aquela busca", async () => {
    const antes = await listarBuscas(ana.id);
    const fd = new FormData();
    fd.set("id", antes[0].id);
    await expect(acoes.apagarBuscaAction(fd)).rejects.toThrow("redirect:/app/pessoas");
    expect((await listarBuscas(ana.id)).map((b) => b.id)).toEqual(antes.slice(1).map((b) => b.id));
  });
});
