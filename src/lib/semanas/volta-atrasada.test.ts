import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import type { SemViagem } from "./sem-viagem";
import { rotinaDe } from "./semanas";
import { fraseDoInicio, type EntradaDaFrase } from "./tudo-certo";
import { voltaAtrasada } from "./volta-atrasada";

// Pedido do dono em 25/12: "se eu tiver sem compra, é para ele meio que ficar de alerta. Mas
// se eu já tiver voltado, não importa isso". Os exemplos são os do cartão mostrado a ele.
// Quem mora no Rio foi no domingo, 10/01/2027, e não comprou a volta de 14 ou 15/01.
const SEXTA_14H = "2027-01-15T17:00:00Z";

function voo(id: string, local: string, rota: string, over: Partial<FlightRow> = {}): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id,
    booking_id: "ativa",
    airline: "G3",
    flight_number: null,
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ...over,
  };
}
const IDA = voo("ida", "2027-01-10T21:00", "SDU>CGH");
const marca = (de: string, para: string, dia: string): SemViagem => ({ id: "m", de, para, dia });

const volta = (
  flights: FlightRow[],
  { now = SEXTA_14H, marcas = [] as SemViagem[], casa = "Rio de Janeiro" } = {},
) =>
  voltaAtrasada({
    rotina: rotinaDe(
      [
        { id: "rio-sp", active: true, ...PONTE_AEREA.rioSp },
        { id: "sp-rio", active: true, ...PONTE_AEREA.spRio },
      ],
      casa,
    )!,
    bookings: [
      { id: "ativa", status: "active" },
      { id: "ativa2", status: "active" },
      { id: "cancelada", status: "cancelled" },
    ] as BookingRow[],
    flights,
    holidays: [],
    marcas,
    now,
    timeZone: "America/Sao_Paulo",
  });

describe("a volta que passou sem compra", () => {
  it("sexta depois das 13h: continua faltando", () => {
    expect(volta([IDA])).toMatchObject({
      tipo: "falta",
      datas: ["2027-01-14", "2027-01-15"],
      depoisDe: "ida",
      trecho: { de: "São Paulo", para: "Rio de Janeiro", dia: "2027-01-14" },
      comprei: "/app/passagens/nova?de=CGH&para=SDU",
    });
  });

  it("enquanto ainda dá para voltar no prazo, quem cobra é a semana", () => {
    expect(volta([IDA], { now: "2027-01-15T12:00:00Z" })).toBeNull();
  });

  it("comprou a volta para sábado, ou só para a terça: some", () => {
    expect(volta([IDA, voo("v", "2027-01-16T10:00", "CGH>SDU")])).toBeNull();
    expect(volta([IDA, voo("v", "2027-01-19T10:00", "CGH>SDU")])).toBeNull();
  });

  it("volta cancelada não conta como compra", () => {
    const cancelada = voo("v", "2027-01-14T19:00", "CGH>SDU", { booking_id: "cancelada" });
    expect(volta([IDA, cancelada])).toMatchObject({ tipo: "falta" });
  });

  it("tocou em Já voltei, ou marcou Volto por outro meio: resolvida", () => {
    const resolvida = { tipo: "resolvida", depoisDe: "ida", para: "Rio de Janeiro" };
    const marcas = [marca("São Paulo", "Rio de Janeiro", "2027-01-14")];
    expect(volta([IDA], { marcas })).toEqual(resolvida);
    expect(volta([{ ...IDA, ignore_missing_return: true }])).toEqual(resolvida);
  });

  it("a viagem seguinte saiu do Rio: ele já tinha voltado", () => {
    const seguinte = voo("i2", "2027-01-17T21:00", "SDU>CGH");
    expect(volta([IDA, seguinte])).toMatchObject({ tipo: "falta", depoisDe: "ida" });
    expect(volta([IDA, seguinte], { now: "2027-01-18T12:00:00Z" })).toBeNull();
  });

  it("não comprou a ida, ou marcou Não viajo nela: sem alerta", () => {
    expect(volta([])).toBeNull();
    const marcas = [marca("Rio de Janeiro", "São Paulo", "2027-01-10")];
    expect(volta([voo("v0", "2027-01-07T19:00", "CGH>SDU")], { marcas })).toBeNull();
  });

  it("de São Paulo ele foi para outra cidade: a rotina não sabe dele", () => {
    expect(volta([IDA, voo("x", "2027-01-13T10:00", "CGH>SSA")])).toBeNull();
  });

  it("fica até a volta da semana seguinte tomar o lugar", () => {
    expect(volta([IDA], { now: "2027-01-20T15:00:00Z" })).toMatchObject({ tipo: "falta" });
    expect(volta([IDA], { now: "2027-01-21T15:00:00Z" })).toBeNull();
  });

  it("ida na sexta: os dias da volta ainda não passaram, sem alerta", () => {
    const sexta = voo("ida", "2027-01-15T06:00", "SDU>CGH");
    expect(volta([sexta], { now: "2027-01-15T12:00:00Z" })).toBeNull();
    const marcas = [
      marca("Rio de Janeiro", "São Paulo", "2027-01-10"),
      marca("São Paulo", "Rio de Janeiro", "2027-01-14"),
    ];
    expect(volta([sexta], { now: "2027-01-15T21:00:00Z", marcas })).toBeNull();
    const sabado = voo("ida", "2027-01-09T08:00", "SDU>CGH");
    const depois = voo("x", "2027-01-09T20:00", "CGH>SSA");
    expect(volta([sabado, depois], { now: "2027-01-09T15:00:00Z" })).toBeNull();
  });

  it("ida no sábado, com conexão ou em duas reservas: vale a volta da semana que começa", () => {
    const sabado = voo("ida", "2027-01-09T08:00", "SDU>CGH");
    const esperado = { tipo: "falta", datas: ["2027-01-14", "2027-01-15"], depoisDe: "ida" };
    expect(volta([sabado])).toMatchObject(esperado);
    expect(volta([{ ...sabado, id: "a", booking_id: "ativa2" }, sabado])).toMatchObject(esperado);
    const conexao = [
      voo("c1", "2027-01-09T06:00", "SDU>CNF", { arrives_at: "2027-01-09T10:00:00Z" }),
      voo("ida", "2027-01-09T08:30", "CNF>CGH"),
    ];
    expect(volta(conexao)).toMatchObject(esperado);
  });

  it("Volto por outro meio vale na conexão e em qualquer das duas reservas", () => {
    const marcada = { ...IDA, ignore_missing_return: true };
    const conexao = voo("c1", "2027-01-10T18:00", "SDU>CNF");
    const resolvida = { tipo: "resolvida" };
    expect(volta([conexao, { ...marcada, origin: "CNF" }])).toMatchObject(resolvida);
    const outra = { ...IDA, id: "o", booking_id: "ativa2" };
    expect(volta([outra, marcada])).toMatchObject(resolvida);
    expect(volta([marcada, outra])).toMatchObject(resolvida);
  });

  it("quem mora em São Paulo: vale para a volta de domingo e segunda", () => {
    const ida = voo("ida", "2027-01-07T19:00", "CGH>SDU");
    const now = "2027-01-11T17:00:00Z";
    expect(volta([ida], { now, casa: "São Paulo" })).toMatchObject({
      tipo: "falta",
      datas: ["2027-01-10", "2027-01-11"],
      trecho: { de: "Rio de Janeiro", para: "São Paulo" },
    });
  });
});

describe("a frase do Início com a volta que passou", () => {
  const entrada = (over: Partial<EntradaDaFrase> = {}): EntradaDaFrase => ({
    semanas: [
      {
        inicio: "2027-01-17",
        fim: "2027-01-23",
        ida: { tipo: "comprada", voo: voo("i2", "2027-01-17T21:00", "SDU>CGH"), passou: false },
        volta: { tipo: "comprada", voo: voo("v2", "2027-01-21T21:00", "CGH>SDU"), passou: false },
        outras: [],
        feriados: [],
      },
    ],
    volta: volta([IDA]),
    problemas: [],
    achados: [],
    gmail: { estado: "ligado", lidoAte: "2027-01-15T16:30:00Z" },
    naoLidos: { total: 0, recebidoEm: null },
    now: SEXTA_14H,
    timeZone: "America/Sao_Paulo",
    ...over,
  });

  it("vem antes do Tudo certo, com Já voltei e Já comprei", () => {
    expect(fraseDoInicio(entrada())).toMatchObject({
      tipo: "falta",
      titulo: "Falta a sua volta.",
      linhas: [
        "Os dias 14/01 e 15/01 passaram e não vi a compra.",
        "O resto está certo até 23/01.",
      ],
      acoes: [
        { tipo: "ja-voltei", trecho: { dia: "2027-01-14" } },
        { tipo: "ja-comprei", href: "/app/passagens/nova?de=CGH&para=SDU" },
      ],
      jaDisse: { trechos: [{ depoisDe: "ida", para: "Rio de Janeiro" }] },
    });
  });

  it("vale também quando não sobra nenhuma semana pela frente", () => {
    expect(fraseDoInicio(entrada({ semanas: [] }))).toMatchObject({ titulo: "Falta a sua volta." });
  });

  it("volta de terça achada no e-mail: pede para conferir", () => {
    const achados = [{ de: "CGH", para: "SDU", dia: "2027-01-19" }];
    expect(fraseDoInicio(entrada({ achados }))).toMatchObject({
      titulo: "Achei a volta de 19/01 no seu e-mail.",
    });
  });

  it("volta antecipada, de quarta, no e-mail: também pede para conferir", () => {
    const achados = [{ de: "CGH", para: "SDU", dia: "2027-01-13" }];
    expect(fraseDoInicio(entrada({ achados }))).toMatchObject({
      titulo: "Achei a volta de 13/01 no seu e-mail.",
      acoes: [{ tipo: "conferir" }, { tipo: "ja-voltei" }],
    });
  });

  it("sem conseguir ler o e-mail, não afirma que falta", () => {
    const gmail = { estado: "ligado", lidoAte: "2027-01-14T12:00:00Z" } as const;
    expect(fraseDoInicio(entrada({ gmail }))).toMatchObject({
      titulo: "Não sei da volta de 14 ou 15/01.",
      acoes: [{ tipo: "ja-voltei" }],
    });
  });

  it("o mesmo e-mail não serve às duas voltas", () => {
    const [s17] = entrada().semanas;
    const semVolta = {
      tipo: "falta" as const,
      datas: ["2027-01-21", "2027-01-22"],
      preco: null,
      monitorId: "sp-rio",
      trecho: { de: "São Paulo", para: "Rio de Janeiro", dia: "2027-01-21" },
      soltar: [],
    };
    const achados = [{ de: "CGH", para: "SDU", dia: "2027-01-19" }];
    const semanas = [{ ...s17, volta: semVolta }];
    expect(fraseDoInicio(entrada({ achados, semanas }))?.linhas).toEqual([
      "Confira para ela entrar no app.",
      "Falta também a volta de 21 ou 22/01.",
    ]);
  });

  it("três dias de volta, por causa de um feriado", () => {
    const v = volta([IDA]);
    const datas = ["2027-01-13", "2027-01-14", "2027-01-15"];
    const tres = v?.tipo === "falta" ? { ...v, datas } : null;
    expect(fraseDoInicio(entrada({ volta: tres }))?.linhas[0]).toBe(
      "Os dias 13/01, 14/01 e 15/01 passaram e não vi a compra.",
    );
  });

  it("depois do Já voltei: tudo certo, e os avisos não cobram o trecho", () => {
    const marcas = [marca("São Paulo", "Rio de Janeiro", "2027-01-14")];
    expect(fraseDoInicio(entrada({ volta: volta([IDA], { marcas }) }))).toMatchObject({
      titulo: "Tudo certo até 23/01.",
      jaDisse: { trechos: [{ depoisDe: "ida", para: "Rio de Janeiro" }] },
    });
  });
});
