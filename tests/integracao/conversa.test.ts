// Nona entrega: a ação da conversa contra o Supabase local, com a API da Anthropic falsa.
import { afterAll, describe, expect, it, vi } from "vitest";
import type { EstadoDaConversa } from "@/app/(app)/app/_inicio/conversa-actions";
import type { Entendido } from "@/lib/conversa/schema";
import {
  admin,
  entrarComo,
  instalarRedeFalsa,
  json,
  novaPessoa,
  rede,
  type PessoaTeste,
} from "./apoio";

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

const { conversarAction } = await import("@/app/(app)/app/_inicio/conversa-actions");
const { saveIntegration } = await import("@/lib/integrations/repo");
const { TETO_DIARIO_EXTRACOES } = await import("@/lib/extract/limites");

const pessoas: PessoaTeste[] = [];
afterAll(async () => {
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});
async function pessoa() {
  const p = await novaPessoa("conversa");
  pessoas.push(p);
  entrarComo(p);
  await saveIntegration(p.id, "anthropic", "chave-ficticia", true);
  return p;
}
const NADA: Entendido = {
  acao: "nao_entendi",
  viagens: [],
  semana: "",
  trechos: "nao_dito",
  monitores: [],
  periodo: "",
  valor: null,
  milhas: null,
  companhia: "nao_dita",
  localizador: "",
  vendedor: "",
  comprados: [],
  tela: "nenhuma",
  pergunta: "",
};
function ia(texto: string, stop_reason = "end_turn", status = 200) {
  instalarRedeFalsa({
    "api.anthropic.com": () =>
      json(
        status === 200
          ? {
              id: "msg",
              type: "message",
              role: "assistant",
              model: "claude-haiku-5-5",
              content: [{ type: "text", text: texto }],
              stop_reason,
              stop_sequence: null,
              usage: { input_tokens: 3000, output_tokens: 200 },
            }
          : { type: "error", error: { type: "authentication_error", message: "x" } },
        status,
      ),
  });
}
const entende = (x: Partial<Entendido>) => ia(JSON.stringify({ ...NADA, ...x }));
const enviar = (campos: Record<string, string>, antes: EstadoDaConversa = { vez: 0 }) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  return conversarAction(antes, f);
};
const dizer = (frase: string, antes?: EstadoDaConversa) => enviar({ passo: "frase", frase }, antes);
const consumo = async (p: PessoaTeste) =>
  (
    await admin()
      .from("extracoes")
      .select("origem, modelo, resultado, tokens_entrada")
      .eq("user_id", p.id)
  ).data;
async function passagem(p: PessoaTeste, dias = 40) {
  const b = await admin()
    .from("bookings")
    .insert({ user_id: p.id, locator: "TESTE1", airline: "AD" })
    .select("id")
    .single();
  const f = await admin()
    .from("flights")
    .insert({
      booking_id: b.data!.id,
      user_id: p.id,
      airline: "AD",
      origin: "CGH",
      destination: "SDU",
      departs_at: new Date(Date.now() + dias * 86_400_000).toISOString(),
    })
    .select("id")
    .single();
  expect(f.error).toBeNull();
  return { id: b.data!.id as string, voo: f.data!.id as string };
}
const situacao = async (id: string) =>
  (await admin().from("bookings").select("status").eq("id", id).single()).data?.status;

describe("falar com o app", () => {
  it("cancelar espera o toque; confirmar grava; desfazer volta", async () => {
    const p = await pessoa();
    const { id } = await passagem(p);
    entende({ acao: "cancelei", viagens: ["v1"] });
    const r = await dizer("Cancelei meu voo");
    expect(r.confirmar?.rotulo).toBe("Confirmar");
    expect(await situacao(id)).toBe("active");
    const feito = await enviar({ passo: "confirmar", dados: r.confirmar!.dados }, r);
    expect(await situacao(id)).toBe("cancelled");
    await enviar({ passo: "desfazer", dados: feito.desfazer! }, feito);
    expect(await situacao(id)).toBe("active");
    expect(await consumo(p)).toEqual([
      { origem: "envio", modelo: "claude-haiku-5-5", resultado: "ok", tokens_entrada: 3000 },
    ]);
    // O localizador não vai para a IA.
    expect(rede.para("api.anthropic.com")[0].corpo).not.toContain("TESTE1");
  });

  it("check-in feito vale na hora e dá para desfazer", async () => {
    const p = await pessoa();
    const { voo } = await passagem(p, 1);
    entende({ acao: "checkin_feito" });
    const feito = async () =>
      (await admin().from("flights").select("checkin_done").eq("id", voo).single()).data
        ?.checkin_done;
    const r = await dizer("Já fiz o check-in");
    expect(await feito()).toBe(true);
    await enviar({ passo: "desfazer", dados: r.desfazer! }, r);
    expect(await feito()).toBe(false);
  });

  it("semana confirmada grava; desfazer tira, e refazer grava de novo", async () => {
    const p = await pessoa();
    const trechos = [{ de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-10" }];
    const dias = async () =>
      (await admin().from("trechos_sem_viagem").select("dia").eq("user_id", p.id)).data;
    const r = await enviar({
      passo: "confirmar",
      dados: JSON.stringify({ tipo: "semana", trechos, soltar: [] }),
    });
    expect(await dias()).toEqual([{ dia: "2027-01-10" }]);
    await enviar({ passo: "desfazer", dados: r.desfazer! }, r);
    expect(await dias()).toEqual([]);
    await enviar({
      passo: "desfazer",
      dados: JSON.stringify({ tipo: "desmarcadas", trechos }),
    });
    expect(await dias()).toEqual([{ dia: "2027-01-10" }]);
  });

  it("mudar de assunto não carrega a frase antiga", async () => {
    const p = await pessoa();
    entende({ acao: "comprei" });
    const r = await dizer("Comprei uma passagem");
    entende({ acao: "cancelei" });
    await passagem(p);
    const q = await dizer("Cancelei um voo", r);
    expect(q.antes).toMatchObject({ frase: "Cancelei um voo", acao: "cancelei" });
  });

  it("a pergunta em aberto acompanha a frase seguinte", async () => {
    await pessoa();
    entende({ acao: "comprei" });
    const r = await dizer("Comprei uma passagem");
    expect(r.antes?.frase).toBe("Comprei uma passagem");
    await dizer("Ônibus", r);
    const enviado = JSON.parse(
      JSON.parse(rede.para("api.anthropic.com")[1].corpo).messages[0].content,
    );
    expect(enviado).toMatchObject({
      frases_anteriores: "Comprei uma passagem",
      pergunta_do_app: r.texto,
      frase: "Ônibus",
    });
  });

  it("uma pessoa não mexe na passagem, no voo nem no alvo de outra", async () => {
    const ana = await pessoa();
    const { id, voo } = await passagem(ana, 1);
    const m = await admin()
      .from("price_monitors")
      .insert({
        user_id: ana.id,
        kind: "weekly",
        origin: "CGH",
        destination: "SDU",
        rule: { kind: "weekly", slots: [{ weekday: 4, from: "00:00", to: "23:59" }] },
        target_cents: 30000,
      })
      .select("id")
      .single();
    expect(m.error).toBeNull();
    await admin().from("flights").update({ checkin_done: true }).eq("id", voo);
    await pessoa();
    const tentar = (passo: string, dados: object) =>
      enviar({ passo, dados: JSON.stringify(dados) });
    expect((await tentar("confirmar", { tipo: "cancelamento", bookingId: id })).erro).toBeTruthy();
    expect(
      (await tentar("confirmar", { tipo: "alvo", ids: [m.data!.id], cents: 100 })).erro,
    ).toBeTruthy();
    await tentar("desfazer", { tipo: "checkin", flightId: voo });
    const naoFeito = await passagem(ana, 1);
    await tentar("confirmar", { tipo: "checkin", flightId: naoFeito.voo });
    const intacto = await admin()
      .from("flights")
      .select("checkin_done")
      .eq("id", naoFeito.voo)
      .single();
    expect(intacto.data?.checkin_done).toBe(false);
    await tentar("desfazer", { tipo: "cancelamento", bookingId: id });
    expect(await situacao(id)).toBe("active");
    const f = await admin().from("flights").select("checkin_done").eq("id", voo).single();
    expect(f.data?.checkin_done).toBe(true);
    const alvo = await admin()
      .from("price_monitors")
      .select("target_cents")
      .eq("id", m.data!.id)
      .single();
    expect(alvo.data?.target_cents).toBe(30000);
  });

  it("resposta fora do formato, cortada ou chave recusada: diz o erro e não grava", async () => {
    const p = await pessoa();
    const { id } = await passagem(p);
    const cancelar = JSON.stringify({ ...NADA, acao: "cancelei", viagens: ["v1"] });
    for (const preparar of [
      () => ia("isto não é json"),
      () => ia(JSON.stringify({ acao: "apagar_tudo" })),
      () => ia(cancelar, "max_tokens"),
      () => ia("", "end_turn", 401),
    ]) {
      preparar();
      const r = await dizer("Cancelei meu voo");
      expect(r.erro).toBeTruthy();
      expect(r.confirmar).toBeUndefined();
    }
    expect(await situacao(id)).toBe("active");
    expect(await consumo(p)).toHaveLength(4);
  });

  it("dados do botão fora do formato não gravam", async () => {
    await pessoa();
    for (const dados of ["", "{}", '{"tipo":"cancelamento","bookingId":"x"}'])
      expect((await enviar({ passo: "confirmar", dados })).erro).toBeTruthy();
  });

  it("com o teto do dia gasto, não chama a IA", async () => {
    const p = await pessoa();
    const linha = { user_id: p.id, origem: "envio", modelo: "x", reforco: false, resultado: "ok" };
    const { error } = await admin()
      .from("extracoes")
      .insert(Array.from({ length: TETO_DIARIO_EXTRACOES }, () => linha));
    expect(error).toBeNull();
    entende({ acao: "ver_viagens" });
    expect((await dizer("Quando é meu próximo voo?")).erro).toMatch(/Teto diário/);
    expect(rede.para("api.anthropic.com")).toHaveLength(0);
  });
});
