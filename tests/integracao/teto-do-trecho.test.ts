// A opinião sobre o preço e a pergunta do teto, contra o Supabase local: o histórico lido
// das duas tabelas, a resposta guardada e o alvo trocado só nos monitores certos.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { addDays, weekday } from "@/lib/holidays/dates";
import { nearHolidayDates } from "@/lib/prices/alerts";
import { getHolidays } from "@/lib/holidays";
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
const { carregarComparador, perguntasDoTeto } = await import("@/lib/prices/historico");
const { listMonitors } = await import("@/lib/prices/repo");
const { responderTetoAction } = await import("@/app/(app)/app/monitor/_lista/teto-actions");

const HOJE = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const ANO = Number(HOJE.slice(0, 4));
const feriados = [ANO, ANO + 1].flatMap((a) => getHolidays(a, { uf: "RJ" }));
/** Datas a mais de 60 dias, longe de feriado. */
const DATAS = Array.from({ length: 80 }, (_, i) => addDays(HOJE, 95 + i))
  .filter((d) => !nearHolidayDates([d], feriados, 3).size)
  .slice(0, 12);
const todoDia = Array.from({ length: 7 }, (_, weekdayN) => ({
  weekday: weekdayN,
  from: "05:00",
  to: "08:00",
}));

let ana: PessoaTeste;
let bia: PessoaTeste;
beforeAll(async () => {
  [ana, bia] = await Promise.all([novaPessoa("teto-ana"), novaPessoa("teto-bia")]);
  const base = {
    kind: "weekly",
    origin: "SDU",
    destination: "CGH",
    rule: { kind: "weekly", slots: todoDia },
    horizon_weeks: 20,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
    margin_cents: 1000,
  };
  for (const p of [ana, bia]) {
    const m = await admin()
      .from("price_monitors")
      .insert([
        { ...base, user_id: p.id, name: "Um", target_cents: 25000 },
        { ...base, user_id: p.id, name: "Dois", target_cents: 25000 },
        { ...base, user_id: p.id, name: "Mais baixo", target_cents: 20000 },
        { ...base, user_id: p.id, name: "Parado", target_cents: 25000, active: false },
      ]);
    if (m.error) throw m.error;
    const voo = (hora: string, centavos: number) => ({ hora, cia: "G3", centavos, paradas: 0 });
    const g = await admin()
      .from("google_do_dia")
      .insert(
        DATAS.map((flight_date, i) => ({
          user_id: p.id,
          origin: "SDU",
          destination: "CGH",
          flight_date,
          visto_em: addDays(HOJE, i === 0 ? -30 : -i),
          // O voo das 12h está fora do horário e não pode puxar o preço para baixo.
          voos: [voo("06:10", 30000 + i * 1000), voo("12:00", 9000)],
        })),
      );
    if (g.error) throw g.error;
  }
});
afterAll(async () => {
  for (const p of [ana, bia]) if (p) await admin().auth.admin.deleteUser(p.id);
});

const alvos = async (p: PessoaTeste) => {
  const { data } = await admin()
    .from("price_monitors")
    .select("name, target_cents")
    .eq("user_id", p.id);
  return Object.fromEntries(data!.map((m) => [m.name, Number(m.target_cents)]));
};
const respostas = async (p: PessoaTeste) =>
  (await admin().from("respostas_do_teto").select("*").eq("user_id", p.id)).data!;
const responder = (campos: Record<string, string>) => {
  const f = new FormData();
  const tudo = {
    origin: "SDU",
    destination: "CGH",
    pergunta: "subir",
    sugerido: "32000",
    resposta: "sim",
    ...campos,
  };
  for (const [k, v] of Object.entries(tudo)) f.append(k, v);
  return responderTetoAction(null, f);
};
const INICIAIS = { Um: 25000, Dois: 25000, "Mais baixo": 20000, Parado: 25000 };

it("a opinião sai do histórico guardado, só nos horários da pessoa", async () => {
  entrarComo(ana);
  const c = await carregarComparador(ana.cliente, ana.id, {
    monitores: await listMonitors(ana.id),
    ctx: { today: HOJE, holidays: feriados, prefs: {} },
  });
  const h = c!.historico({ origin: "SDU", destination: "CGH" }).longe;
  expect(h).toMatchObject({ precos: 12, datas: 12, menorCents: 30000, baratoAteCents: 32000 });
  expect(weekday(DATAS[0])).toBeGreaterThanOrEqual(0);
});

it("pergunta que não vale mais, ou valor trocado no navegador, não muda nada", async () => {
  entrarComo(ana);
  const ruins: Record<string, string>[] = [
    { sugerido: "99900" },
    { pergunta: "baixar" },
    { origin: "CGH", destination: "SDU" },
    { resposta: "talvez" },
    { origin: "sdu'" },
  ];
  for (const ruim of ruins) expect(await responder(ruim)).toMatchObject({ ok: false });
  expect(await alvos(ana)).toEqual(INICIAIS);
  expect(await respostas(ana)).toEqual([]);
});

it("não: guarda a resposta, não muda o teto e não pergunta de novo", async () => {
  entrarComo(bia);
  expect(await responder({ resposta: "nao" })).toMatchObject({ ok: true });
  expect(await alvos(bia)).toEqual(INICIAIS);
  expect(await respostas(bia)).toMatchObject([
    { pergunta: "subir", aceitou: false, teto_cents: 26000, sugerido_cents: 32000 },
  ]);
  expect(await responder({ resposta: "sim" })).toMatchObject({ ok: false });
  expect(await alvos(bia)).toEqual(INICIAIS);
});

it("sim: o teto vira o sugerido só nos monitores ligados que usavam o teto do trecho", async () => {
  entrarComo(ana);
  const r = await responder({});
  expect(r?.ok).toBe(true);
  expect(r?.texto.replace(/\u00a0/g, " ")).toBe("Teto de Rio → São Paulo agora é R$ 320.");
  expect(await alvos(ana)).toEqual({ ...INICIAIS, Um: 31000, Dois: 31000 });
  expect(await respostas(ana)).toHaveLength(1);
});

it("se a leitura das respostas falha, a tela segue sem a pergunta", async () => {
  const ctx = { today: HOJE, holidays: feriados, prefs: {} };
  entrarComo(bia);
  const monitores = await listMonitors(bia.id);
  const comparador = await carregarComparador(bia.cliente, bia.id, { monitores, ctx });
  const semTabela = {
    from: () => bia.cliente.from("tabela_que_nao_existe"),
  } as unknown as typeof bia.cliente;
  expect(
    await perguntasDoTeto(semTabela, bia.id, { monitores, ctx, comparador: comparador! }),
  ).toEqual([]);
});
