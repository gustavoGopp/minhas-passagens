import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cenario, codigoDa, semanaDo } from "./avaliacao/cenario";
import { iaEnsaiada, registrar, type Lance, type PedidoCurto } from "./avaliacao/ia-ensaiada";
import { campo } from "./blocos";
import { MAX_PASSOS } from "./limites";
import { conversaSchema, lembrar, type Fala } from "./memoria";

vi.mock("server-only", () => ({}));
const { responder } = await import("./agente");

afterEach(() => vi.useRealTimers());

const c = cenario();
const S17 = semanaDo(c, "2027-01-17");
async function falar(frase: string, lances: Lance[], conversa: Fala[] = []) {
  const { cliente, pedidos } = iaEnsaiada(...lances);
  return { r: await responder("", { frase, conversa }, c, cliente), pedidos };
}
const SOMA: Lance = {
  usa: [
    {
      nome: "somar_gastos",
      pedido: { de: "2026-11", ate: "2026-11", meio: "tudo", companhia: "todas" },
    },
  ],
};

describe("consultar antes de responder", () => {
  it("devolve o resultado da consulta e só acrescenta à conversa com a IA", async () => {
    const { r, pedidos } = await falar("quanto gastei em novembro?", [
      SOMA,
      { diz: "Você gastou:", mostrar: ["g1"] },
    ]);
    expect(r).toMatchObject({ ok: true, decisao: { tipo: "resposta", texto: "Você gastou:" } });
    expect(pedidos).toHaveLength(2);
    // O começo não muda entre os passos: a API recusa o raciocínio se mudar.
    expect(pedidos[1].messages.slice(0, 1)).toEqual(pedidos[0].messages);
    expect([pedidos[1].system, pedidos[1].tools]).toEqual([pedidos[0].system, pedidos[0].tools]);
    expect(JSON.stringify(pedidos[1].messages.at(-1))).toContain("990,00");
    expect(r.chamadas.map((x) => x.reforco)).toEqual([false, true]);
  });
  it("consulta fora do formato volta como erro, sem derrubar", async () => {
    const { r, pedidos } = await falar("quanto gastei?", [
      {
        usa: [
          { nome: "somar_gastos", pedido: { de: "2026" } },
          { nome: "apagar_tudo", pedido: {} },
        ],
      },
      { diz: "De qual mês?" },
    ]);
    expect(pedidos[1].messages.at(-1)?.content).toMatchObject([
      { is_error: true, tool_use_id: "uso-1-0" },
      { is_error: true, tool_use_id: "uso-1-1" },
    ]);
    expect(r).toMatchObject({ decisao: { tipo: "pergunta", texto: "De qual mês?" } });
  });
  it("não consulta para sempre", async () => {
    const { r, pedidos } = await falar("quanto gastei?", Array(MAX_PASSOS + 2).fill(SOMA));
    expect(pedidos).toHaveLength(MAX_PASSOS);
    expect(r).toMatchObject({ ok: false });
  });
  it("passou do tempo, para e diz", async () => {
    vi.useFakeTimers({ now: 0 });
    const { cliente } = iaEnsaiada(SOMA, SOMA);
    const create = cliente.messages.create.bind(cliente.messages);
    const lenta = {
      messages: {
        create: (...p: Parameters<typeof create>) => {
          vi.setSystemTime(Date.now() + 44_000);
          return create(...p);
        },
      },
    } as unknown as typeof cliente;
    const r = await responder("", { frase: "quanto gastei?", conversa: [] }, c, lenta);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("demorou") });
    expect(r.chamadas).toHaveLength(1);
  });
});

describe("a resposta que os cartões não provam", () => {
  const errada: Lance = { diz: "Sim, está comprada.", mostrar: [`${S17}.volta`] };
  it("volta para a IA, com o motivo", async () => {
    const { r, pedidos } = await falar("tenho a volta do dia 21?", [
      errada,
      { diz: "Não. Falta a volta.", mostrar: [`${S17}.volta`] },
    ]);
    expect(pedidos[1].messages.at(-1)?.content).toMatch(/passagem comprada/);
    expect(r).toMatchObject({ decisao: { texto: "Não. Falta a volta." } });
  });
  it("errou de novo: o app mostra os cartões, sem o texto dela", async () => {
    const { r } = await falar("tenho a volta do dia 21?", [errada, errada, errada]);
    expect(r).toMatchObject({
      decisao: { texto: "Veja o que achei:", blocos: [{ tipo: "falta", datas: "21 ou 22/01" }] },
    });
  });
  it("os cartões também não eram os pedidos: diz que não achou bem assim", async () => {
    const outroDia: Lance = { diz: "É este:", mostrar: ["v3"] };
    const { r } = await falar("que horas é meu voo do dia 11 de janeiro?", [
      outroDia,
      outroDia,
      outroDia,
    ]);
    expect(r).toMatchObject({ decisao: { texto: "Não achei bem assim. Veja se é isto:" } });
  });
  it("errou de novo e não mostrou nada: não responde", async () => {
    const { r } = await falar("cancela meu voo", [
      { diz: "Pronto, cancelei." },
      { diz: "Já cancelei seu voo." },
      { diz: "Feito." },
    ]);
    expect(r).toMatchObject({ ok: false });
  });
});

describe("registrar", () => {
  it("pergunta com “quanto” ou “quando” não vira registro nenhum", async () => {
    const { r, pedidos } = await falar("quanto que eu gastei em novembro", [
      SOMA,
      { usa: [registrar({ acao: "nao_viajo" })] },
      { diz: "Você gastou:", mostrar: ["g1"] },
    ]);
    expect(pedidos).toHaveLength(3);
    expect(r).toMatchObject({ decisao: { tipo: "resposta", texto: "Você gastou:" } });
  });
  it("falou de confirmar sem registrar: volta, e o registro vale", async () => {
    const { r } = await falar("não viajo na semana do dia 21", [
      { diz: "Confirme no cartão do app para marcar." },
      { usa: [registrar({ acao: "nao_viajo", semanas: [S17] })] },
    ]);
    expect(r).toMatchObject({ acao: "nao_viajo", decisao: { tipo: "marcar" } });
  });
  it("pediu e a IA só escreveu: o app exige o registro, uma vez", async () => {
    const frase = "não viajo na semana do dia 17 e apaga o voo do dia 11";
    const texto: Lance = { diz: "Não apago voo por aqui; a semana do dia 17 eu levo." };
    const { r, pedidos } = await falar(frase, [
      texto,
      { usa: [registrar({ acao: "nao_viajo", semanas: [S17], palavras: frase })] },
    ]);
    expect(pedidos.map((p) => p.tool_choice)).toEqual([
      undefined,
      { type: "tool", name: "registrar" },
    ]);
    // O começo da conversa não muda: a API recusa o raciocínio se mudar.
    expect(pedidos[1].messages.slice(0, 1)).toEqual(pedidos[0].messages);
    expect(r).toMatchObject({ ok: true, acao: "nao_viajo" });
  });
  it("numa pergunta, o app não exige registro", async () => {
    const { pedidos } = await falar("quais voos eu cancelei?", [
      { diz: "Nenhum deles vale mais?" },
    ]);
    expect(pedidos).toHaveLength(1);
  });
  it("pergunta não vira registro de compra", async () => {
    for (const frase of [
      "já comprei passagem pro fim de semana do dia nove",
      "comprei a volta do dia 7?",
    ]) {
      const { r, pedidos } = await falar(frase, [
        { usa: [registrar({ acao: "comprei" })] },
        { diz: "Sim.", mostrar: [codigoDa(c, "volta-07-01")] },
      ]);
      expect(pedidos).toHaveLength(2);
      expect(r).toMatchObject({ decisao: { tipo: "resposta", texto: "Sim." } });
    }
  });
  it("“já comprei” com a companhia e a hora conta uma compra", async () => {
    const compra = registrar({
      acao: "comprei",
      companhia: "AD",
      comprados: [
        { origem: "CGH", destino: "SDU", partida: "2027-01-21T19:00", chegada: "", numero: "" },
      ],
    });
    const frase = "já comprei a volta do dia 21 de janeiro, azul às 19h";
    const { r } = await falar(frase, [{ usa: [compra] }]);
    expect(r).toMatchObject({ decisao: { tipo: "confirmar-compra" } });
    const pergunta = await falar(`${frase}?`, [
      { usa: [compra] },
      { diz: "Não. Falta a volta.", mostrar: [`${S17}.volta`] },
    ]);
    expect(pergunta.r).toMatchObject({ decisao: { tipo: "resposta" } });
  });
  it("comprar de verdade segue as regras de sempre", async () => {
    const { r } = await falar("comprei a passagem de quinta", [
      { usa: [registrar({ acao: "comprei" })] },
    ]);
    expect(r).toMatchObject({
      acao: "comprei",
      decisao: { tipo: "pergunta", texto: "De qual companhia? Ou foi ônibus?" },
    });
  });
  it("duas coisas: vão para o mesmo cartão, numa chamada ou em duas", async () => {
    const check: PedidoCurto = {
      acao: "checkin_feito",
      viagens: ["v1"],
      palavras: "já fiz o check-in",
    };
    const semana: PedidoCurto = {
      acao: "nao_viajo",
      semanas: [S17],
      palavras: "não viajo na semana do dia 21",
    };
    for (const usa of [[registrar(check, semana)], [registrar(check), registrar(semana)]]) {
      const { r } = await falar("já fiz o check-in e não viajo na semana do dia 21", [{ usa }]);
      expect(r).toMatchObject({
        acao: "checkin_feito",
        decisao: {
          tipo: "plano",
          itens: [{ faz: { tipo: "checkin" } }, { faz: { tipo: "nao_viajo" } }],
        },
      });
    }
  });
  it("cancelou, com dois voos no dia: pergunta qual, com a companhia e a hora", async () => {
    const { r } = await falar("cancelei o voo do dia 28 de janeiro", [
      { usa: [registrar({ acao: "cancelei", viagens: ["v8", "v9"] })] },
    ]);
    expect(r).toMatchObject({
      decisao: { tipo: "pergunta", texto: expect.stringMatching(/LATAM.*19:00.*Azul.*21:00/) },
    });
  });
});

describe("o que pode dar errado na API", () => {
  it("resposta cortada, recusada ou fora do formato não aparece", async () => {
    for (const lance of [
      { cru: "isto não é json" },
      { cru: '{"texto":"oi"}' },
      { cru: '{"texto":"oi","mostrar":[],"tela":"nenhuma"}', parada: "max_tokens" },
      { cru: "", parada: "refusal" },
    ] satisfies Lance[]) {
      const { r } = await falar("oi", [lance]);
      expect(r).toMatchObject({ ok: false, chamadas: [{ resultado: "invalido" }] });
    }
  });
  it("a chamada sem resposta conta um gasto estimado, nunca zero", async () => {
    const { cliente } = iaEnsaiada({ caiu: true });
    const r = await responder("", { frase: "oi", conversa: [] }, c, cliente);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("demorou") });
    expect(r.chamadas[0].tokensEntrada).toBeGreaterThan(1000);
    expect(r.chamadas[0].tokensSaida).toBeGreaterThan(0);
  });
  it("chave recusada diz o que fazer, e a chamada fica registrada", async () => {
    const cliente = {
      messages: {
        create: async () => {
          throw new Anthropic.AuthenticationError(401, {}, "x", new Headers());
        },
      },
    } as unknown as Parameters<typeof responder>[3];
    const r = await responder("", { frase: "oi", conversa: [] }, c, cliente);
    expect(r).toMatchObject({
      ok: false,
      error: expect.stringContaining("Integrações"),
      chamadas: [{ resultado: "erro" }],
    });
  });
});

describe("a conversa lembrada", () => {
  it("vai para a IA, com os cartões em palavras e sem o localizador", async () => {
    const primeira = await falar("quando é meu próximo voo?", [
      { diz: "No domingo, às 10h.", mostrar: ["v1"] },
    ]);
    if (!primeira.r.ok || primeira.r.decisao.tipo !== "resposta") throw new Error("sem resposta");
    expect(JSON.stringify(primeira.r.decisao.blocos)).toContain("FICT01");
    const conversa = lembrar([], "quando é meu próximo voo?", primeira.r.decisao);
    const { pedidos } = await falar(
      "e a volta?",
      [{ diz: "Na quarta.", mostrar: ["v2"] }],
      conversa,
    );
    const enviado = JSON.stringify(pedidos[0].messages);
    expect(enviado).toContain("No domingo, às 10h.");
    expect(enviado).toContain("27/12 às 10:00");
    expect(enviado).not.toContain("FICT01");
  });
  it("o cartão de confirmar a compra é lembrado sem o código", () => {
    const [fala] = lembrar([], "comprei", {
      texto: "Salvar esta passagem?",
      blocos: [campo("Código", "ABC123"), campo("Valor", "R$ 120")],
    });
    expect(fala.app).toContain("R$ 120");
    expect(fala.app).not.toContain("ABC123");
  });
  it("guarda só as últimas falas, no tamanho aceito de volta", () => {
    let conversa: Fala[] = [];
    for (let i = 0; i < 10; i++)
      conversa = lembrar(conversa, `frase ${i}`, { texto: "x".repeat(5000) });
    expect(conversa.map((f) => f.pessoa)).toEqual([4, 5, 6, 7, 8, 9].map((i) => `frase ${i}`));
    expect(conversaSchema.safeParse(conversa).success).toBe(true);
  });
});
