import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/holidays/dates";
import type { FlightRow } from "@/lib/trips/draft";
import type { Conselho } from "./conselho";
import type { Perna, Semana } from "./semanas";
import { fraseDoInicio, type EntradaDaFrase } from "./tudo-certo";

// As regras da frase do Início, aprovadas pelo dono em 24/12 com o alerta a 14 dias:
// https://claude.ai/artifact/1nCCyB139tPQpEx1MHrqzo. Cada "linha N" é uma linha da tabela.
// Hoje é sexta, 08/01/2027, às 9h em Brasília.
const AGORA = "2027-01-08T12:00:00Z";
const LIDO = "2027-01-08T09:10:00Z"; // hoje, 6h10
const ONTEM = "2027-01-07T09:10:00Z"; // ontem, 6h10

const voo = (id: string, local: string): FlightRow => ({
  id,
  booking_id: `b-${id}`,
  airline: "G3",
  flight_number: null,
  origin: "SDU",
  destination: "CGH",
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const comprada = (id: string, local: string, passou = false): Perna => ({
  tipo: "comprada",
  voo: voo(id, local),
  passou,
});
const falta = (datas: string[], cents: number | null = null): Perna => ({
  tipo: "falta",
  datas,
  preco: cents ? { monitorId: "m", date: datas[0], time: "19:00", cents, vistoEm: AGORA } : null,
  monitorId: "m",
  trecho: { de: "São Paulo", para: "Rio de Janeiro", dia: datas[0] },
  soltar: [],
});
const faltaIda = (datas: string[]): Perna => ({
  ...(falta(datas) as Extract<Perna, { tipo: "falta" }>),
  trecho: { de: "Rio de Janeiro", para: "São Paulo", dia: datas[0] },
});
const semana = (inicio: string, fim: string, ida: Perna | null, volta: Perna | null): Semana => ({
  inicio,
  fim,
  ida,
  volta,
  outras: [],
  feriados: [],
});
const ATUAL = semana(
  "2027-01-03",
  "2027-01-09",
  comprada("i0", "2027-01-04T07:00", true),
  comprada("v0", "2027-01-07T19:00", true),
);
const IDA_11 = comprada("i1", "2027-01-11T07:00");
const VOLTA_14 = comprada("v1", "2027-01-14T19:00");
const S17 = semana(
  "2027-01-17",
  "2027-01-23",
  comprada("i2", "2027-01-18T07:00"),
  comprada("v2", "2027-01-22T09:00"),
);
const s10 = (ida: Perna, volta: Perna) => semana("2027-01-10", "2027-01-16", ida, volta);
const s24 = (ida: Perna, volta: Perna) => semana("2027-01-24", "2027-01-30", ida, volta);
const FALTA_24 = s24(falta(["2027-01-24", "2027-01-25"]), falta(["2027-01-28", "2027-01-29"]));
const FALTA_14 = falta(["2027-01-14", "2027-01-15"], 31000);

const entrada = (over: Partial<EntradaDaFrase> = {}): EntradaDaFrase => ({
  semanas: [ATUAL, s10(IDA_11, VOLTA_14), S17, FALTA_24],
  problemas: [],
  achados: [],
  gmail: { estado: "ligado", lidoAte: LIDO },
  naoLidos: { total: 0, recebidoEm: null },
  now: AGORA,
  timeZone: "America/Sao_Paulo",
  ...over,
});
const frase = (over: Partial<EntradaDaFrase> = {}) => fraseDoInicio(entrada(over))!;

describe("quando está tudo certo", () => {
  it("linha 1: a data é a véspera do primeiro trecho que falta", () => {
    expect(frase()).toMatchObject({
      tipo: "certo",
      titulo: "Tudo certo até 23/01.",
      linhas: ["4 voos comprados. Depois, falta a ida de 24 ou 25/01."],
      prova: "E-mails lidos hoje às 6h10.",
      acoes: [],
    });
  });

  it("linha 2: com tudo comprado, vai até o fim das 4 semanas", () => {
    const cheia = s24(comprada("i3", "2027-01-25T07:00"), comprada("v3", "2027-01-28T19:00"));
    expect(frase({ semanas: [ATUAL, s10(IDA_11, VOLTA_14), S17, cheia] })).toMatchObject({
      titulo: "Tudo certo até 30/01.",
      linhas: ["6 voos comprados."],
    });
  });

  it("linha 3: não viajo, ônibus, outro meio e feriado contam como resolvido", () => {
    const onibus = comprada("o", "2027-01-11T07:00");
    if (onibus.tipo === "comprada") onibus.voo.airline = "BUS";
    const f = frase({
      semanas: [
        ATUAL,
        s10(onibus, { tipo: "sem-viagem", marcas: ["x"] }),
        semana("2027-01-17", "2027-01-23", { tipo: "outro-meio" }, { tipo: "feriado" }),
        FALTA_24,
      ],
    });
    expect(f).toMatchObject({
      titulo: "Tudo certo até 23/01.",
      linhas: ["1 viagem comprada. Depois, falta a ida de 24 ou 25/01."],
    });
  });

  it("sem nenhuma compra pela frente, não fala em voos", () => {
    const nada = s10({ tipo: "feriado" }, { tipo: "feriado" });
    expect(frase({ semanas: [ATUAL, nada] })).toMatchObject({
      titulo: "Tudo certo até 16/01.",
      linhas: [],
    });
  });
});

describe("quando falta algo", () => {
  it("linha 5: falta a 14 dias ou menos vira a frase, com preço e ações", () => {
    expect(frase({ semanas: [ATUAL, s10(IDA_11, FALTA_14), S17, FALTA_24] })).toMatchObject({
      tipo: "falta",
      titulo: "Falta a volta de 14 ou 15/01.",
      linhas: [
        "R$\u00a0310, qui 14/01 às 19:00, Google, hoje às 9h.",
        "O resto está certo até 23/01.",
      ],
      prova: "E-mails lidos hoje às 6h10.",
      acoes: [
        { tipo: "ver-trecho", href: "/app/trecho/volta-2027-01-14" },
        { tipo: "nao-viajo", trecho: { dia: "2027-01-14" } },
      ],
      falta: {
        qual: "volta",
        dia: "2027-01-14",
        preco: { cents: 31000 },
        visto: "Google, hoje às 9h",
      },
    });
  });

  it('com o número do voo, "Comprar" abre a compra dele (regra 11 da compra)', () => {
    const comprar = "/app/comprar?de=CGH&para=SDU&dia=2027-01-14&hora=19%3A00&voo=G31001";
    const volta = falta(["2027-01-14", "2027-01-15"], 31000);
    if (volta.tipo === "falta" && volta.preco) volta.preco.comprar = comprar;
    expect(frase({ semanas: [ATUAL, s10(IDA_11, volta), S17, FALTA_24] }).acoes[0]).toEqual({
      tipo: "comprar",
      href: comprar,
    });
  });

  it("o limite: 14 dias é alerta, 15 ainda é tudo certo", () => {
    const em = (dia: string) =>
      frase({ semanas: [semana("2027-01-17", "2027-01-23", null, falta([dia]))] }).tipo;
    expect(em("2027-01-22")).toBe("falta");
    expect(em("2027-01-23")).toBe("certo");
  });

  it("sem preço visto, diz isso", () => {
    const f = frase({ semanas: [s10(IDA_11, falta(["2027-01-14"])), S17] });
    expect(f.linhas[0]).toBe("Sem preço ainda.");
  });

  it("linha 6: com duas faltas perto, fala da mais próxima e cita a outra", () => {
    const s17 = semana(
      "2027-01-17",
      "2027-01-23",
      falta(["2027-01-17", "2027-01-18"]),
      comprada("v2", "2027-01-22T09:00"),
    );
    const f = frase({ semanas: [ATUAL, s10(IDA_11, FALTA_14), s17] });
    expect(f.titulo).toBe("Falta a volta de 14 ou 15/01.");
    expect(f.linhas[1]).toBe("Falta também a ida de 17 ou 18/01.");
  });

  it("linha 7: a compra que espera confirmação não vira falta", () => {
    const f = frase({
      semanas: [ATUAL, s10(IDA_11, FALTA_14), S17, FALTA_24],
      achados: [{ de: "CGH", para: "SDU", dia: "2027-01-14" }],
    });
    expect(f).toMatchObject({
      tipo: "achei",
      titulo: "Achei a volta de 14/01 no seu e-mail.",
      acoes: [{ tipo: "conferir", href: "/app/nova?jeito=gmail" }],
    });
  });

  it("volta comprada para a véspera do costume ainda é a volta da semana", () => {
    const achados = [{ de: "GRU", para: "GIG", dia: "2027-01-13" }];
    expect(frase({ semanas: [s10(IDA_11, FALTA_14)], achados }).titulo).toBe(
      "Achei a volta de 13/01 no seu e-mail.",
    );
  });

  it("a ida achada no e-mail não esconde a volta que falta", () => {
    const f = frase({
      semanas: [s10(faltaIda(["2027-01-10", "2027-01-11"]), falta(["2027-01-14"]))],
      achados: [{ de: "SDU", para: "CGH", dia: "2027-01-10" }],
    });
    expect(f.titulo).toBe("Achei a ida de 10/01 no seu e-mail.");
    expect(f.linhas).toContain("Falta também a volta de 14/01.");
  });

  it("a segunda falta já achada no e-mail não aparece como falta", () => {
    const s17 = semana("2027-01-17", "2027-01-23", falta(["2027-01-17", "2027-01-18"]), null);
    const achados = [{ de: "CGH", para: "SDU", dia: "2027-01-18" }];
    expect(frase({ semanas: [s10(IDA_11, FALTA_14), s17], achados }).linhas[1]).toBe(
      "Achei a ida de 18/01 no seu e-mail: confira em Importar.",
    );
  });

  it("achado de outra semana, ou no sentido contrário, não conta", () => {
    for (const a of [
      { de: "CGH", para: "SDU", dia: "2027-01-21" },
      { de: "SDU", para: "CGH", dia: "2027-01-14" },
    ])
      expect(frase({ semanas: [s10(IDA_11, FALTA_14)], achados: [a] }).tipo).toBe("falta");
  });

  it("linha 8: problema em voo comprado vem antes do trecho que falta", () => {
    const f = frase({
      semanas: [ATUAL, s10(IDA_11, FALTA_14), S17],
      problemas: [
        { dia: "2027-01-18", motivo: "Dois bilhetes para o mesmo voo.", href: "/b", chave: "k" },
        { dia: "2027-01-11", motivo: "Um e-mail diz que ele mudou.", href: "/a", chave: "k" },
      ],
    });
    expect(f).toMatchObject({
      tipo: "confira",
      titulo: "Confira o voo de 11/01.",
      linhas: ["Um e-mail diz que ele mudou.", "Falta também a volta de 14 ou 15/01."],
      acoes: [{ tipo: "conferir", href: "/a" }],
    });
  });
});

it("problema que já passou, ou depois das 4 semanas, não tira o tudo certo", () => {
  const p = (dia: string) =>
    frase({ problemas: [{ dia, motivo: "x", href: "/a", chave: "k" }] }).tipo;
  expect(p("2027-01-07")).toBe("certo");
  expect(p("2027-03-04")).toBe("certo");
  expect(p("2027-01-30")).toBe("confira");
});

describe("a janela de 12 semanas (exemplo 11, aprovado em 27/12/2026)", () => {
  /** Doze semanas compradas, de 10/01 a 03/04; `muda` troca a volta de uma. */
  const doze = (muda: Record<number, Perna> = {}) =>
    Array.from({ length: 12 }, (_, i) => {
      const dia = (n: number) => addDays("2027-01-10", 7 * i + n);
      const volta = muda[i] ?? comprada(`v${i}`, `${dia(4)}T19:00`);
      return semana(dia(0), dia(6), comprada(`i${i}`, `${dia(1)}T07:00`), volta);
    });

  it("a falta depois das 4 semanas entra na frase", () => {
    expect(frase({ semanas: doze({ 6: falta(["2027-02-25", "2027-02-26"]) }) })).toMatchObject({
      titulo: "Tudo certo até 24/02.",
      linhas: ["13 voos comprados. Depois, falta a volta de 25 ou 26/02."],
    });
  });

  it("problema longe não vira a frase, mas o tudo certo para antes dele", () => {
    const problemas = [{ dia: "2027-03-04", motivo: "Compra repetida.", href: "/a", chave: "k" }];
    expect(frase({ semanas: doze(), problemas })).toMatchObject({
      tipo: "certo",
      titulo: "Tudo certo até 03/03.",
      linhas: ["15 voos comprados. Depois, confira o voo de 04/03."],
      jaDisse: { problema: null },
    });
    // A falta vem antes do problema: a frase fala dela.
    const semanas = doze({ 6: falta(["2027-02-25", "2027-02-26"]) });
    expect(frase({ semanas, problemas }).titulo).toBe("Tudo certo até 24/02.");
  });
});

describe("o conselho do trecho que falta (27/12/2026)", () => {
  const onibus: Conselho = {
    tipo: "onibus",
    garantir: false,
    titulo: "Vá de ônibus",
    detalhe: "Faltam 6 dias e o preço não chegou ao teto.",
  };
  const compre: Conselho = { tipo: "comprar", titulo: "Compre", detalhe: null };
  const volta = falta(["2027-01-14", "2027-01-15"], 31000);
  if (volta.tipo === "falta" && volta.preco) volta.preco.comprar = "/app/comprar?x";
  const com = (c: Conselho | null, perna = volta) =>
    frase({ semanas: [s10(IDA_11, perna), S17], conselhoDe: () => c });

  it("vem com a frase; o botão de comprar só quando o conselho é comprar", () => {
    expect(com(onibus)).toMatchObject({
      conselho: onibus,
      acoes: [{ tipo: "ver-trecho", href: "/app/trecho/volta-2027-01-14" }, { tipo: "nao-viajo" }],
    });
    expect(com(compre).acoes[0].tipo).toBe("comprar");
    expect(com(null).acoes[0].tipo).toBe("comprar");
  });

  it("garanta o ônibus: não para a passagem achada no e-mail, nem sem ler o e-mail", () => {
    const garanta: Conselho = { ...onibus, garantir: true };
    const semanas = [s10(IDA_11, VOLTA_14), S17, s24(IDA_11, falta(["2027-01-28"], 90000))];
    const linhas = (over: Partial<EntradaDaFrase>) =>
      frase({ semanas, conselhoDe: () => garanta, ...over }).onibus.map((l) => l.texto);
    expect(linhas({})).toEqual(["Volta de 28/01: garanta o ônibus"]);
    expect(linhas({ achados: [{ de: "CGH", para: "SDU", dia: "2027-01-28" }] })).toEqual([]);
    expect(linhas({ gmail: { estado: "ligado", lidoAte: ONTEM } })).toEqual([]);
    expect(linhas({ gmail: { estado: "desconectado", lidoAte: null } })).toEqual([]);
    // O trecho da frase já traz o conselho junto dele.
    expect(linhas({ semanas: [s10(IDA_11, FALTA_14)] })).toEqual([]);
  });

  it("vale também sem preço", () => {
    expect(com(onibus, falta(["2027-01-14"])).conselho).toEqual(onibus);
  });
});

describe("quando o app não tem certeza", () => {
  const parado = { estado: "ligado", lidoAte: ONTEM } as const;

  it("linha 9: leitura velha e trecho faltando: não sei", () => {
    const semanas = [ATUAL, s10(IDA_11, FALTA_14), S17, FALTA_24];
    expect(frase({ semanas, gmail: parado })).toMatchObject({
      tipo: "nao-sei",
      titulo: "Não sei da volta de 14 ou 15/01.",
      linhas: [
        "Não consigo ler seu e-mail desde ontem, 6h10. Se você comprou depois disso, ainda não vi. Estou tentando de novo.",
      ],
      prova: null,
    });
  });

  it("linha 10: leitura velha sem nada faltando: a frase fica datada", () => {
    expect(frase({ gmail: parado })).toMatchObject({
      tipo: "nao-sei",
      titulo: "Até ontem, 6h10, tudo certo até 23/01.",
      prova: null,
    });
  });

  it("o limite é 12 horas", () => {
    const tipo = (lidoAte: string) => frase({ gmail: { estado: "ligado", lidoAte } }).tipo;
    expect(tipo("2027-01-08T00:00:00Z")).toBe("certo");
    expect(tipo("2027-01-07T23:59:00Z")).toBe("nao-sei");
  });

  it("leitura de vários dias atrás leva a data", () => {
    const f = frase({ gmail: { estado: "ligado", lidoAte: "2027-01-05T09:10:00Z" } });
    expect(f.titulo).toBe("Até 05/01, 6h10, tudo certo até 23/01.");
  });

  it("parada que depende da pessoa diz onde resolver, em vez de 'tentando de novo'", () => {
    for (const espera of ["custo", "erro"] as const) {
      const f = frase({ gmail: { ...parado, espera } });
      expect(f.linhas.at(-1)).toMatch(/em Importar\.$/);
      expect(f.linhas.join()).not.toMatch(/tentando/);
      expect(f.acoes).toEqual([{ tipo: "conferir", href: "/app/nova?jeito=gmail" }]);
    }
  });

  it("não sei de uma volta também cita a outra falta", () => {
    const s17 = semana("2027-01-17", "2027-01-23", falta(["2027-01-17", "2027-01-18"]), null);
    const f = frase({ semanas: [s10(IDA_11, FALTA_14), s17], gmail: parado });
    expect(f.linhas[1]).toBe("Falta também a ida de 17 ou 18/01.");
  });

  it("sem rotina não há frase", () => {
    expect(fraseDoInicio(entrada({ semanas: [] }))).toBeNull();
  });

  it("nunca leu: não afirma que está tudo certo", () => {
    expect(frase({ gmail: { estado: "ligado", lidoAte: null } })).toMatchObject({
      tipo: "nao-sei",
      titulo: "Ainda não li seu e-mail.",
    });
  });

  it("linha 11: Gmail desconectado vale na hora", () => {
    expect(frase({ gmail: { estado: "desconectado", lidoAte: LIDO } })).toMatchObject({
      tipo: "desconectado",
      titulo: "Não estou vendo seu e-mail.",
      acoes: [{ tipo: "reconectar", href: "/app/ajustes?ver=gmail" }],
      prova: null,
    });
  });

  it("problema em voo comprado aparece mesmo com a leitura parada", () => {
    const problemas = [
      { dia: "2027-01-11", motivo: "Um e-mail diz que ele mudou.", href: "/a", chave: "k" },
    ];
    expect(frase({ gmail: parado, problemas }).tipo).toBe("confira");
  });

  it("problema com o Gmail desconectado: diz as duas coisas", () => {
    const f = frase({
      gmail: { estado: "desconectado", lidoAte: LIDO },
      problemas: [{ dia: "2027-01-11", motivo: "Horários se cruzam.", href: "/a", chave: "k" }],
    });
    expect(f.tipo).toBe("confira");
    expect(f.linhas).toContain("Também não estou vendo seu e-mail.");
    expect(f.acoes.map((a) => a.tipo)).toEqual(["conferir", "reconectar"]);
    expect(f.prova).toBeNull();
  });

  it("linha 12: e-mail que não abriu não muda a frase, só acrescenta a linha", () => {
    const f = frase({ naoLidos: { total: 1, recebidoEm: "2027-01-05T15:00:00Z" } });
    expect(f.titulo).toBe("Tudo certo até 23/01.");
    expect(f.aviso).toEqual({
      texto: "Não consegui ler 1 e-mail de 05/01.",
      href: "/app/nova?jeito=gmail",
    });
    expect(frase({ naoLidos: { total: 3, recebidoEm: "2027-01-05T15:00:00Z" } }).aviso?.texto).toBe(
      "Não consegui ler 3 e-mails, o último de 05/01.",
    );
  });

  it("quem nunca ligou o Gmail: a frase vale pelo que está no app, sem prova de leitura", () => {
    expect(frase({ gmail: { estado: "sem-gmail", lidoAte: null } })).toMatchObject({
      tipo: "certo",
      prova: "Pelo que está no app.",
    });
  });
});

describe("o que Precisa de você não repete", () => {
  const VOLTA_DA_I1 = { depoisDe: "i1", para: "Rio de Janeiro" };
  it("o trecho que falta leva o voo que vem antes dele; o problema, a chave", () => {
    expect(frase().jaDisse).toEqual({
      problema: null,
      trechos: [{ depoisDe: "v2", para: "Rio de Janeiro" }],
    });
    const semanas = [ATUAL, s10(IDA_11, FALTA_14), S17];
    expect(frase({ semanas }).jaDisse).toEqual({ problema: null, trechos: [VOLTA_DA_I1] });
    const problemas = [{ dia: "2027-01-11", motivo: "x", href: "/a", chave: "k" }];
    expect(frase({ semanas, problemas }).jaDisse).toEqual({
      problema: "k",
      trechos: [VOLTA_DA_I1],
    });
  });

  it("trecho marcado com 'Não viajo' está resolvido", () => {
    const semViagem = { tipo: "sem-viagem", marcas: ["x"] } as unknown as Perna;
    expect(frase({ semanas: [ATUAL, s10(IDA_11, semViagem)] }).jaDisse.trechos).toEqual([
      VOLTA_DA_I1,
    ]);
  });

  it("Gmail desconectado não fala do que falta: os avisos continuam", () => {
    const f = frase({
      semanas: [ATUAL, s10(IDA_11, FALTA_14)],
      gmail: { estado: "desconectado", lidoAte: null },
    });
    expect(f.jaDisse).toEqual({ problema: null, trechos: [] });
  });
});
