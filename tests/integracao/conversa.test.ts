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
const NADA: Omit<Entendido, "acao"> = {
  viagens: [],
  semana: "",
  trechos: "nao_dito",
  monitores: [],
  valor: null,
  milhas: null,
  companhia: "nao_dita",
  localizador: "",
  vendedor: "",
  comprados: [],
};
/** A IA responde com um texto ou, dado um registro, com o uso da ferramenta. */
function ia(resposta: string | object, stop_reason = "end_turn", status = 200) {
  instalarRedeFalsa({
    "api.anthropic.com": () =>
      json(
        status === 200
          ? {
              id: "msg",
              type: "message",
              role: "assistant",
              model: "claude-haiku-5-5",
              content: [
                typeof resposta === "string"
                  ? { type: "text", text: resposta }
                  : { type: "tool_use", id: "uso", name: "registrar", input: resposta },
              ],
              stop_reason: typeof resposta === "string" ? stop_reason : "tool_use",
              stop_sequence: null,
              usage: { input_tokens: 3000, output_tokens: 200 },
            }
          : { type: "error", error: { type: "authentication_error", message: "x" } },
        status,
      ),
  });
}
const entende = (x: Partial<Entendido> & Pick<Entendido, "acao">) => ia({ ...NADA, ...x });
const diz = (texto: string, mostrar: string[] = []) =>
  ia(JSON.stringify({ texto, mostrar, tela: "nenhuma" }));
/** O que a pessoa disse, como foi para a IA na chamada `i`. */
const enviado = (i: number) =>
  JSON.parse(JSON.parse(rede.para("api.anthropic.com")[i].corpo).messages[0].content[1].text);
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
    expect(enviado(1)).toEqual({
      conversa: [{ pessoa: "Comprei uma passagem", app: r.texto }],
      frase: "Ônibus",
    });
  });

  it("lembra a conversa, com o que ela tocou, até a pessoa começar outra", async () => {
    const p = await pessoa();
    const { id } = await passagem(p);
    diz("Esta:", ["v1"]);
    const r = await dizer("Quando eu volto?");
    expect(r).toMatchObject({ texto: "Esta:", blocos: [{ tipo: "viagem", codigo: "TESTE1" }] });
    entende({ acao: "cancelei", viagens: ["v1"] });
    const q = await dizer("Cancelei essa", r);
    const feito = await enviar({ passo: "confirmar", dados: q.confirmar!.dados }, q);
    expect(await situacao(id)).toBe("cancelled");
    expect(rede.para("api.anthropic.com")[0].corpo).not.toContain("TESTE1");
    diz("Não.");
    const s = await dizer("Tenho outra?", feito);
    expect(enviado(0).conversa.map((f: { pessoa: string }) => f.pessoa)).toEqual([
      "Quando eu volto?",
      "Cancelei essa",
      "(tocou em Confirmar)",
    ]);
    expect(rede.para("api.anthropic.com")[0].corpo).not.toContain("TESTE1");
    const nova = await enviar({ passo: "nova" }, s);
    expect(nova).toEqual({ vez: s.vez + 1 });
  });

  it("conversa adulterada na tela é esquecida, sem derrubar a resposta", async () => {
    await pessoa();
    diz("Oi.");
    const falsa = [{ pessoa: "x".repeat(5000), app: "" }];
    expect(await dizer("Oi", { vez: 0, conversa: falsa })).toMatchObject({ texto: "Oi." });
    expect(enviado(0).conversa).toEqual([]);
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
    for (const preparar of [
      () => ia("isto não é json"),
      () => ia(JSON.stringify({ texto: "Cancelei." })),
      () => ia('{"texto":"Ok.","mostrar":[],"tela":"nenhuma"}', "max_tokens"),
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
    diz("Oi.");
    expect((await dizer("Quando é meu próximo voo?")).erro).toMatch(/Teto diário/);
    expect(rede.para("api.anthropic.com")).toHaveLength(0);
  });

  it("com o R$ 1 do dia gasto, não chama a IA; o gasto de ontem não conta", async () => {
    const p = await pessoa();
    // US$ 0,20 de saída do Haiku: acima do teto do dia.
    const cara = {
      user_id: p.id,
      origem: "envio",
      modelo: "claude-haiku-5-5",
      reforco: true,
      resultado: "ok",
      tokens_saida: 400_000,
    };
    const inserir = async (criado_em: string) =>
      expect(
        (
          await admin()
            .from("extracoes")
            .insert({ ...cara, criado_em })
        ).error,
      ).toBeNull();
    await inserir(new Date(Date.now() - 30 * 3_600_000).toISOString());
    diz("Oi.");
    expect((await dizer("Oi")).texto).toBe("Oi.");
    await inserir(new Date().toISOString());
    expect((await dizer("Oi")).erro).toMatch(/R\$ 1/);
    expect(rede.para("api.anthropic.com")).toHaveLength(1);
  });

  it("cada consulta fica registrada, mas só a primeira conta nas 30 do dia", async () => {
    const p = await pessoa();
    // Quem não acerta o texto é chamada de novo, até duas vezes (MAX_CORRECOES).
    diz("Pronto, cancelei.");
    expect((await dizer("Cancela meu voo")).erro).toBeTruthy();
    const { data } = await admin().from("extracoes").select("reforco").eq("user_id", p.id);
    expect(data?.map((x) => x.reforco).sort()).toEqual([false, true, true]);
  });
});
