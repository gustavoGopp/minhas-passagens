// O plano no toque, contra o Supabase local: exemplos 10 a 15 da tabela aprovada pelo dono em
// 25/12/2026 (gravar item por item, dizer o que falhou, conferir de novo e desfazer).
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoDaConversa } from "@/app/(app)/app/_inicio/conversa-actions";
import type { Contexto } from "@/lib/conversa/contexto";
import type { ItemDoPlano } from "@/lib/conversa/plano-tipos";
import { addDays } from "@/lib/holidays/dates";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { admin, entrarComo, novaPessoa, type PessoaTeste } from "./apoio";

const quebrar = vi.hoisted(() => ({ alvo: false, leituras: Infinity }));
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
vi.mock("@/lib/prices/repo", async (original) => {
  const real = await original<typeof import("@/lib/prices/repo")>();
  return {
    ...real,
    mudarAlvo: async (...p: Parameters<typeof real.mudarAlvo>) => {
      if (quebrar.alvo) throw new Error("banco fora");
      return real.mudarAlvo(...p);
    },
  };
});
vi.mock("@/lib/conversa/carregar", async (original) => {
  const real = await original<typeof import("@/lib/conversa/carregar")>();
  return {
    carregarContexto: async (...p: Parameters<typeof real.carregarContexto>) => {
      if (quebrar.leituras-- <= 0) throw new Error("rede fora");
      return real.carregarContexto(...p);
    },
  };
});

const { conversarAction } = await import("@/app/(app)/app/_inicio/conversa-actions");
const { carregarContexto } = await import("@/lib/conversa/carregar");

const pessoas: PessoaTeste[] = [];
beforeEach(() => Object.assign(quebrar, { alvo: false, leituras: Infinity }));
afterAll(async () => {
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

const lido = async <T>(q: PromiseLike<{ data: T; error: unknown }>) => {
  const { data, error } = await q;
  expect(error).toBeNull();
  return data;
};
async function monitor(p: PessoaTeste, m: (typeof PONTE_AEREA)["rioSp" | "spRio"], cents: number) {
  const r = await lido(
    admin()
      .from("price_monitors")
      .insert({
        user_id: p.id,
        kind: "weekly",
        origin: m.origin,
        destination: m.destination,
        rule: m.rule,
        target_cents: cents,
        margin_cents: 1000,
        active: true,
      })
      .select("id")
      .single(),
  );
  return r!.id as string;
}
async function passagem(p: PessoaTeste, dia: string, rota = "CGH>SDU", companhia = "AD") {
  const [origin, destination] = rota.split(">");
  const b = await lido(
    admin()
      .from("bookings")
      .insert({ user_id: p.id, airline: companhia, amount_cents: 23800 })
      .select("id")
      .single(),
  );
  const f = await lido(
    admin()
      .from("flights")
      .insert({
        booking_id: b!.id,
        user_id: p.id,
        airline: companhia,
        origin,
        destination,
        departs_at: new Date(`${dia}T19:05:00-03:00`).toISOString(),
      })
      .select("id")
      .single(),
  );
  return { id: b!.id as string, voo: f!.id as string };
}
/** Uma pessoa com a rotina, e a sexta semana dela já com a volta comprada. */
async function cena() {
  const p = await novaPessoa("plano");
  pessoas.push(p);
  entrarComo(p);
  await admin().from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", p.id);
  const ida = await monitor(p, PONTE_AEREA.rioSp, 28000);
  const volta = await monitor(p, PONTE_AEREA.spRio, 28000);
  const antes = await contexto(p);
  const comprada = antes.semanas![6];
  const { id, voo } = await passagem(p, addDays(comprada.inicio, 4));
  const c = await contexto(p);
  // Semanas inteiras por comprar, longe de feriado.
  const livres = c.semanas!.filter((s) => s.ida?.tipo === "falta" && s.volta?.tipo === "falta");
  return { p, ida, volta, voo, passagem: id, livres, c };
}
const contexto = (p: PessoaTeste): Promise<Contexto> =>
  carregarContexto(p.id, new Date().toISOString());

const item = (titulo: string, faz: ItemDoPlano["faz"]): ItemDoPlano => ({
  titulo,
  detalhe: "",
  faz,
});
const enviar = (campos: [string, string][], antes: EstadoDaConversa = { vez: 0 }) => {
  const f = new FormData();
  for (const [k, v] of campos) f.append(k, v);
  return conversarAction(antes, f);
};
const fazer = (
  itens: ItemDoPlano[],
  marcados = itens.map((_, i) => i),
  extra: { duvidas?: object[]; escolhas?: [string, string][] } = {},
) =>
  enviar([
    ["passo", "fazer"],
    ["dados", JSON.stringify({ itens, duvidas: extra.duvidas ?? [], feitos: [] })],
    ...marcados.map((i): [string, string] => ["item", String(i)]),
    ...(extra.escolhas ?? []),
  ]);
const tocar = (passo: string, dados: string, antes: EstadoDaConversa) =>
  enviar(
    [
      ["passo", passo],
      ["dados", dados],
    ],
    antes,
  );

const marcas = async (p: PessoaTeste) =>
  (await lido(admin().from("trechos_sem_viagem").select("dia").eq("user_id", p.id)))!.length;
const alvoDe = async (id: string) =>
  (await lido(admin().from("price_monitors").select("target_cents").eq("id", id).single()))!
    .target_cents as number;
const usoDe = async (id: string) =>
  (await lido(admin().from("flights").select("sem_uso").eq("id", id).single()))!.sem_uso as unknown;
const deDatas = async (p: PessoaTeste) =>
  (await lido(
    admin()
      .from("price_monitors")
      .select("id, active, target_cents, margin_cents, provider, rule, origin")
      .eq("user_id", p.id)
      .eq("kind", "dates"),
  ))!;

/** O plano do desenho aprovado: duas semanas, a volta comprada e o alvo dos dois. */
const doDesenho = (x: Awaited<ReturnType<typeof cena>>) => [
  item("Semana A", { tipo: "nao_viajo", semana: x.livres[1].inicio, quais: ["ida", "volta"] }),
  item("Semana B", { tipo: "nao_viajo", semana: x.livres[2].inicio, quais: ["ida", "volta"] }),
  item("Não vou usar", { tipo: "uso", flightId: x.voo, valor: "nao_viajo" }),
  item("Alvo da volta", { tipo: "alvo", id: x.volta, cents: 25000 }),
  item("Alvo da ida", { tipo: "alvo", id: x.ida, cents: 25000 }),
];

describe("exemplos 5 e 13: faz o que ficou marcado e desfaz tudo num toque", () => {
  it("item desmarcado não grava; Desfazer devolve cada coisa", async () => {
    const x = await cena();
    const r = await fazer(doDesenho(x), [0, 1, 2, 3]);
    expect(r.texto).toBe("Pronto, fiz os 4.");
    expect(r.feitos?.linhas.map((l) => l.estado)).toEqual(["feito", "feito", "feito", "feito"]);
    expect([await marcas(x.p), await usoDe(x.voo)]).toEqual([4, "nao_viajo"]);
    expect([await alvoDe(x.volta), await alvoDe(x.ida)]).toEqual([25000, 28000]);

    const d = await tocar("desfazer-plano", r.feitos!.desfazer!, r);
    expect(d.texto).toBe("Desfeito.");
    expect([await marcas(x.p), await usoDe(x.voo), await alvoDe(x.volta)]).toEqual([
      0,
      null,
      28000,
    ]);
  });
  it("monitores em datas: um por sentido, com alvo e margem do semanal e fonte grátis", async () => {
    const x = await cena();
    const dias = x.livres.slice(1, 4).map((s) => s.inicio);
    const itens = dias.map((dia) =>
      item(`Vigiar ${dia}`, {
        tipo: "monitorar",
        qual: "ida",
        cents: 28000,
        dias: [{ dia, from: "12:00", to: "23:59" }],
      }),
    );
    const r = await fazer(itens);
    expect(r.texto).toBe("Pronto, fiz os 3.");
    expect(await deDatas(x.p)).toEqual([
      expect.objectContaining({
        active: true,
        target_cents: 28000,
        margin_cents: 1000,
        provider: "travelpayouts",
        origin: "SDU",
        rule: {
          kind: "dates",
          ranges: dias.map((d) => ({ start: d, end: d, from: "12:00", to: "23:59" })),
        },
      }),
    ]);
    // De novo, com um dia a mais: só o novo é criado.
    const outro = x.livres[4].inicio;
    const s = await fazer([
      ...itens,
      item("Outro", {
        tipo: "monitorar",
        qual: "ida",
        cents: 28000,
        dias: [{ dia: outro, from: "12:00", to: "23:59" }],
      }),
    ]);
    expect(s.texto).toBe("Pronto, fiz os 4.");
    expect(await deDatas(x.p)).toHaveLength(2);
    // Desfazer desliga o que este plano criou, sem apagar e sem mexer no primeiro.
    await tocar("desfazer-plano", s.feitos!.desfazer!, s);
    expect((await deDatas(x.p)).map((m) => m.active).sort()).toEqual([false, true]);
  });
});

describe("itens que mexem um no outro", () => {
  it("o monitor nasce com o alvo do cartão, mesmo que o de toda semana mude junto", async () => {
    const x = await cena();
    const vigiar = item("Vigiar", {
      tipo: "monitorar",
      qual: "ida",
      cents: 28000,
      dias: [{ dia: x.livres[1].inicio, from: "12:00", to: "23:59" }],
    });
    const r = await fazer([item("Alvo", { tipo: "alvo", id: x.ida, cents: 25000 }), vigiar]);
    expect(r.texto).toBe("Pronto, fiz os 2.");
    expect(await deDatas(x.p)).toEqual([expect.objectContaining({ target_cents: 28000 })]);
  });
  it("cancelei a volta e não viajo na mesma semana: os dois gravam, e o Desfazer devolve", async () => {
    const x = await cena();
    const semana = x.livres[1].inicio;
    const { id } = await passagem(x.p, addDays(semana, 4));
    const agora = async () => (await contexto(x.p)).semanas!.find((s) => s.inicio === semana);
    const r = await fazer([
      item("Não viajo", { tipo: "nao_viajo", semana, quais: ["ida", "volta"] }),
      item("Cancelar", { tipo: "cancelamento", bookingId: id }),
    ]);
    expect(r.texto).toBe("Pronto, fiz os 2.");
    expect(await agora()).toMatchObject({
      ida: { tipo: "sem-viagem" },
      volta: { tipo: "sem-viagem" },
    });
    await tocar("desfazer-plano", r.feitos!.desfazer!, r);
    expect(await marcas(x.p)).toBe(0);
    expect((await agora())?.volta?.tipo).toBe("comprada");
  });
});

describe("o Desfazer que não deu certo continua à mão", () => {
  it("o que falhou fica com o botão; sem ler nada, a tela fica como estava", async () => {
    const x = await cena();
    const r = await fazer(doDesenho(x), [0, 3]);
    quebrar.alvo = true;
    const d = await tocar("desfazer-plano", r.feitos!.desfazer!, r);
    expect(d.texto).toBe("Desfiz 1 de 2. Um não gravou.");
    expect(d.feitos?.quantos).toBe(1);
    quebrar.leituras = 0;
    const caiu = await tocar("desfazer-plano", d.feitos!.desfazer!, d);
    expect(caiu.erro).toBeTruthy();
    Object.assign(quebrar, { alvo: false, leituras: Infinity });
    const fim = await tocar("desfazer-plano", caiu.feitos!.desfazer!, caiu);
    expect(fim.texto).toBe("Desfeito.");
    expect(await alvoDe(x.volta)).toBe(28000);
  });
});

describe("exemplos 10 e 11: um falha, e nunca “feito” sem ter gravado", () => {
  it("faz os outros, diz qual falhou e tenta só esse de novo", async () => {
    const x = await cena();
    quebrar.alvo = true;
    const r = await fazer(doDesenho(x), [0, 1, 2, 3]);
    expect(r.texto).toBe("Fiz 3 de 4. Um não gravou.");
    expect(r.feitos?.linhas[0]).toMatchObject({
      titulo: "Alvo da volta",
      estado: "falhou",
      detalhe: expect.stringMatching(/Não gravou. Continua em R\$\s280/),
    });
    expect([await marcas(x.p), await alvoDe(x.volta)]).toEqual([4, 28000]);

    quebrar.alvo = false;
    const s = await tocar("fazer", r.feitos!.tentar!, r);
    expect(s.texto).toBe("Pronto, fiz os 4.");
    expect(await alvoDe(x.volta)).toBe(25000);
    expect(await marcas(x.p)).toBe(4);
    // O Desfazer ainda alcança os três de antes.
    await tocar("desfazer-plano", s.feitos!.desfazer!, s);
    expect([await marcas(x.p), await alvoDe(x.volta), await usoDe(x.voo)]).toEqual([
      0,
      28000,
      null,
    ]);
  });
  it("sem conseguir ler de volta, não diz “feito”; tentar de novo confere e o Desfazer vale", async () => {
    const x = await cena();
    quebrar.leituras = 1;
    const r = await fazer(doDesenho(x), [0, 3]);
    expect(r.texto).toBe("Não consegui confirmar 2 de 2.");
    expect(r.texto).not.toMatch(/fiz|pronto/i);
    expect(r.feitos?.linhas.every((l) => l.estado === "incerto")).toBe(true);
    quebrar.leituras = Infinity;
    const s = await tocar("fazer", r.feitos!.tentar!, r);
    expect(s.texto).toBe("Pronto, fiz os 2.");
    await tocar("desfazer-plano", s.feitos!.desfazer!, s);
    expect([await marcas(x.p), await alvoDe(x.volta)]).toEqual([0, 28000]);
  });
  it("sem conseguir ler antes, não grava nada", async () => {
    const x = await cena();
    quebrar.leituras = 0;
    const r = await fazer(doDesenho(x));
    expect(r.erro).toBeTruthy();
    expect(await marcas(x.p)).toBe(0);
  });
});

describe("exemplo 12: confere tudo de novo no toque", () => {
  it("o mesmo plano duas vezes não grava em dobro", async () => {
    const x = await cena();
    const itens = [
      ...doDesenho(x),
      item("Salvar", {
        tipo: "compra",
        rascunho: compra(addDays(x.livres[3].inicio, 4)),
      } as ItemDoPlano["faz"]),
    ];
    const r = await fazer(itens);
    expect(r.texto).toBe("Pronto, fiz os 6.");
    const s = await fazer(itens);
    expect(s.texto).toBe("Pronto, fiz os 6.");
    // Nada foi feito agora: não há o que desfazer.
    expect(s.feitos?.desfazer).toBeUndefined();
    expect(await marcas(x.p)).toBe(4);
    expect(await lido(admin().from("bookings").select("id").eq("user_id", x.p.id))).toHaveLength(2);
  });
  it("toque dobrado na mesma tela devolve o mesmo resultado, com o Desfazer", async () => {
    const x = await cena();
    const campos: [string, string][] = [
      ["passo", "fazer"],
      ["dados", JSON.stringify({ itens: doDesenho(x), duvidas: [], feitos: [] })],
      ["item", "0"],
    ];
    const r = await enviar(campos);
    const s = await enviar(campos, r);
    expect(s.feitos).toEqual(r.feitos);
  });
  it("semana comprada nesse meio-tempo é pulada, com o motivo", async () => {
    const x = await cena();
    const itens = doDesenho(x);
    await passagem(x.p, addDays(x.livres[1].inicio, 4));
    const r = await fazer(itens, [0, 1]);
    expect(r.texto).toBe("Fiz 1 de 2. Um ficou sem fazer.");
    expect(r.feitos?.linhas[0]).toMatchObject({
      titulo: "Semana A",
      estado: "fora",
      detalhe: expect.stringMatching(/volta foi comprada/),
    });
    expect(await marcas(x.p)).toBe(2);
    expect(r.feitos?.tentar).toBeUndefined();
  });
  it("uma pessoa não faz nem desfaz nas coisas de outra", async () => {
    const ana = await cena();
    await cena();
    const itens = doDesenho(ana);
    const r = await fazer([itens[2], itens[3]]);
    expect(r.feitos?.linhas.map((l) => l.estado)).toEqual(["fora", "fora"]);
    await tocar(
      "desfazer-plano",
      JSON.stringify([
        { titulo: "x", volta: { tipo: "alvo", id: ana.volta, antes: 100, pus: 28000 } },
        { titulo: "y", volta: { tipo: "desligar", id: ana.volta } },
      ]),
      { vez: 0 },
    );
    expect([await usoDe(ana.voo), await alvoDe(ana.volta)]).toEqual([null, 28000]);
  });
});

describe("exemplo 8 e 14: escolha pendente e o que não volta", () => {
  it("a dúvida sem escolha fica sem fazer; escolhida, é feita", async () => {
    const x = await cena();
    const outra = await passagem(x.p, addDays(x.c.semanas![6].inicio, 4), "CGH>SDU", "LA");
    const uso = (flightId: string) =>
      item("Não vou usar", { tipo: "uso", flightId, valor: "nao_viajo" });
    const duvidas = [
      {
        pergunta: "Qual volta?",
        opcoes: [
          { rotulo: "Azul", item: uso(x.voo) },
          { rotulo: "LATAM", item: uso(outra.voo) },
        ],
      },
    ];
    const [semana] = doDesenho(x);
    const r = await fazer([semana], [0], { duvidas });
    expect(r.texto).toBe("Fiz 1 de 2. Um ficou sem fazer.");
    expect(r.feitos?.linhas[0]).toMatchObject({ titulo: "Qual volta?", estado: "fora" });
    const s = await fazer([semana], [0], { duvidas, escolhas: [["duvida-0", "1"]] });
    expect(s.texto).toBe("Pronto, fiz os 2.");
    expect([await usoDe(x.voo), await usoDe(outra.voo)]).toEqual([null, "nao_viajo"]);
  });
  it("a passagem salva fica, com o caminho; alvo mudado à mão também", async () => {
    const x = await cena();
    const r = await fazer([
      item("Salvar", {
        tipo: "compra",
        rascunho: compra(addDays(x.livres[3].inicio, 4)),
      } as ItemDoPlano["faz"]),
      item("Alvo da volta", { tipo: "alvo", id: x.volta, cents: 25000 }),
      item("Alvo da ida", { tipo: "alvo", id: x.ida, cents: 25000 }),
    ]);
    expect(r.texto).toBe("Pronto, fiz os 3.");
    expect(r.link?.href).toMatch(/^\/app\/passagens\//);
    expect(JSON.stringify(r.blocos)).toMatch(/passagem.*Desfazer/);
    await admin().from("price_monitors").update({ target_cents: 26000 }).eq("id", x.volta);
    const d = await tocar("desfazer-plano", r.feitos!.desfazer!, r);
    expect(d.texto).toBe("Desfiz 1 de 2. Um ficou como está.");
    expect([await alvoDe(x.volta), await alvoDe(x.ida)]).toEqual([26000, 28000]);
    expect(await lido(admin().from("bookings").select("id").eq("user_id", x.p.id))).toHaveLength(2);
  });
});

function compra(dia: string) {
  return {
    locator: "",
    airline: "BUS",
    seller: "Buser",
    channel: "airline",
    amount: "120,00",
    currency: "BRL",
    miles: "",
    taxes: "",
    purchased_on: new Date().toISOString().slice(0, 10),
    tag: "personal",
    status: "active",
    source: "text",
    notes: "",
    legs: [
      {
        airline: "BUS",
        flight_number: "",
        origin: "CGH",
        destination: "SDU",
        departure_local: `${dia}T22:00`,
        arrival_local: "",
        passenger: "",
      },
    ],
  };
}
