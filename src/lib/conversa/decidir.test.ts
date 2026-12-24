import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { SemViagem } from "@/lib/semanas/sem-viagem";
import { proximasSemanas, rotinaDe } from "@/lib/semanas/semanas";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { spendByMonth } from "@/lib/trips/reports";
import { montarContexto, paraOModelo, type MonitorDaConversa } from "./contexto";
import { viagem, type Bloco } from "./blocos";
import { antesQueVale, decidir as decidirEmBlocos } from "./decidir";
import { entendidoSchema, type Entendido } from "./schema";

// Os exemplos do cartão aprovado pelo dono em 24/12/2026. Cada "exemplo N" é uma linha dele:
//  1. "Não viajo na semana do dia 14": marca ida e volta, com Desfazer.
//  2. "Quando é meu próximo voo?", "Quanto gastei em novembro?": responde.
//  3. "Já fiz o check-in": anota.
//  4. "Comprei ônibus para domingo às 18h, R$ 120": mostra pronto, a pessoa salva.
//  5. "Cancelei o voo do dia 21": mostra qual, a pessoa confirma.
//  6. "Avisa se a volta baixar de R$ 250": mostra o alvo novo, a pessoa confirma.
//  7. Ficou em dúvida: pergunta antes de gravar.
//  8. Nunca compra, apaga ou cancela na companhia.
// Mora no Rio: ida SDU → CGH (dom ou seg), volta CGH → SDU (qui ou sex).
// Hoje é quinta, 24/12/2026, ao meio-dia.
/** Cada peça da resposta como a pessoa a lê na tela, em uma linha. */
function emTexto(b: Bloco): string {
  switch (b.tipo) {
    case "viagem":
      return [
        `${b.dia} às ${b.hora}`,
        b.rota,
        b.quem,
        b.nota,
        b.codigo && `código ${b.codigo}`,
        b.checkin && `check-in ${b.checkin}`,
      ]
        .filter(Boolean)
        .join(", ");
    case "valor":
      return `${b.nome}: ${b.valor}`;
    case "campo":
      return `${b.nome}: ${b.antes ? `de ${b.antes} para ` : ""}${b.valor}`;
    case "nota":
      return b.texto;
  }
}
function decidir(...p: Parameters<typeof decidirEmBlocos>) {
  const { ...d } = decidirEmBlocos(...p);
  const linhas = "blocos" in d ? d.blocos?.map(emTexto) : undefined;
  if ("blocos" in d) delete (d as { blocos?: Bloco[] }).blocos;
  return linhas ? { ...d, linhas } : d;
}
const AGORA = "2026-12-24T15:00:00Z";
const monitor = (
  id: string,
  rota: { origin: string; destination: string; rule: MonitorDaConversa["rule"] },
): MonitorDaConversa => ({
  id,
  name: null,
  active: true,
  origin: rota.origin,
  destination: rota.destination,
  rule: rota.rule,
  target_cents: 30000,
  margin_cents: null,
  margin_pct: null,
});
const MONITORES = [monitor("para-sp", PONTE_AEREA.rioSp), monitor("para-rio", PONTE_AEREA.spRio)];

function passagem(id: string, extra: Partial<BookingRow> = {}): BookingRow {
  return {
    id,
    locator: "TESTE1",
    airline: "AD",
    seller: "Loja Secreta",
    channel: "airline",
    amount_cents: 20000,
    currency: "BRL",
    miles: null,
    taxes_cents: null,
    purchased_on: "2026-11-10",
    tag: "personal",
    status: "active",
    source: "manual",
    notes: null,
    ...extra,
  };
}
function trecho(
  id: string,
  booking_id: string,
  local: string,
  rota: string,
  extra: Partial<FlightRow> = {},
): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id,
    booking_id,
    airline: "AD",
    flight_number: "6406",
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: "Pessoa Fictícia",
    checkin_done: false,
    ...extra,
  };
}

function contexto(
  voos: FlightRow[] = [],
  marcas: SemViagem[] = [],
  bookings: BookingRow[] = [...new Set(voos.map((v) => v.booking_id))].map((id) => passagem(id)),
  now = AGORA,
) {
  const timeZone = "America/Sao_Paulo";
  const rotina = rotinaDe(MONITORES, "Rio de Janeiro")!;
  const semanas = proximasSemanas({
    rotina,
    bookings,
    flights: voos,
    precos: [],
    holidays: [],
    marcas,
    now,
    timeZone,
    quantas: 16,
  });
  return montarContexto({
    now,
    timeZone,
    bookings,
    flights: voos,
    semanas,
    rotina,
    monitores: MONITORES,
    meses: spendByMonth(bookings),
  });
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
const e = (x: Partial<Entendido>): Entendido => entendidoSchema.parse({ ...NADA, ...x });
/** O código curto da semana que contém o dia, como o modelo o veria. */
function semanaDe(c: ReturnType<typeof contexto>, dia: string) {
  const i = c.semanas!.findIndex((s) => s.inicio <= dia && dia <= s.fim);
  expect(i).toBeGreaterThanOrEqual(0);
  return `s${i + 1}`;
}

describe("exemplo 1: não viajo", () => {
  const frase = "Não viajo na semana do dia 14";
  it("marca a ida e a volta da semana certa", () => {
    const c = contexto();
    const d = decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-14") }), c);
    expect(d).toMatchObject({
      tipo: "marcar",
      trechos: [
        { de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-10" },
        { de: "São Paulo", para: "Rio de Janeiro", dia: "2027-01-14" },
      ],
    });
    expect(JSON.stringify(d)).toMatch(/Ida.*10 ou 11\/01.*Volta.*14 ou 15\/01/);
  });
  it("só a volta, se foi o que a pessoa disse", () => {
    const c = contexto();
    const d = decidir(
      "não volto na semana do dia 14",
      e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-14"), trechos: "volta" }),
      c,
    );
    expect(d).toMatchObject({ tipo: "marcar", trechos: [{ dia: "2027-01-14" }] });
  });
  it("não marca o trecho já comprado, e diz isso", () => {
    const c = contexto([trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH")]);
    const d = decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-14") }), c);
    expect(d).toMatchObject({ tipo: "marcar", trechos: [{ dia: "2027-01-14" }] });
    expect(JSON.stringify(d)).toMatch(/ida já está comprada/);
  });
  it("com os dois comprados não grava nada", () => {
    const c = contexto([
      trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH"),
      trecho("f2", "b2", "2027-01-14T19:00", "CGH>SDU"),
    ]);
    const d = decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-14") }), c);
    expect(d.tipo).toBe("resposta");
  });
  it("semana que não contém o dia citado vira pergunta", () => {
    const c = contexto();
    const d = decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-21") }), c);
    expect(d.tipo).toBe("pergunta");
  });
  it("mês errado e dia de outro mês também viram pergunta", () => {
    const c = contexto();
    const fevereiro = e({ acao: "nao_viajo", semana: semanaDe(c, "2027-02-14") });
    expect(decidir(frase, fevereiro, c).tipo).toBe("pergunta");
    expect(decidir("não viajo na semana de 14/01", fevereiro, c).tipo).toBe("pergunta");
    expect(decidir("não viajo na semana do dia 14 de fevereiro", fevereiro, c).tipo).toBe("marcar");
    expect(decidir("não viajo na semana de 14/02", fevereiro, c).tipo).toBe("marcar");
  });
  it("sem dizer a semana, ou com semana inventada, pergunta", () => {
    const c = contexto();
    for (const semana of ["", "s99", "14/01"])
      expect(decidir("não vou viajar", e({ acao: "nao_viajo", semana }), c).tipo).toBe("pergunta");
  });
  it("a resposta curta à pergunta vale para conferir o dia", () => {
    const c = contexto();
    const d = decidir(
      "a do dia 21",
      e({ acao: "nao_viajo", semana: semanaDe(c, "2027-01-21") }),
      c,
      "não viajo na semana do dia 14",
    );
    expect(d.tipo).toBe("marcar");
  });
  it("sem monitores semanais, explica em vez de falhar", () => {
    const c = { ...contexto(), semanas: null };
    expect(decidir(frase, e({ acao: "nao_viajo", semana: "s1" }), c).tipo).toBe("resposta");
  });
  it("mudou de ideia: tira a marca", () => {
    const c = contexto(
      [],
      [{ id: "m1", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-10" }],
    );
    const d = decidir(
      "vou viajar sim na semana do dia 14",
      e({ acao: "vou_viajar", semana: semanaDe(c, "2027-01-14") }),
      c,
    );
    expect(d).toMatchObject({ tipo: "desmarcar", ids: ["m1"] });
  });
});

describe("exemplo 2: perguntas", () => {
  it("o próximo voo sai dos dados do app", () => {
    const c = contexto([trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH")]);
    const d = decidir("Quando é meu próximo voo?", e({ acao: "ver_viagens", viagens: ["v1"] }), c);
    expect(d).toMatchObject({ tipo: "resposta" });
    const texto = JSON.stringify(d);
    expect(texto).toContain("11/01/2027 às 07:00");
    expect(texto).toContain("SDU → CGH");
    expect(texto).toContain("TESTE1");
  });
  it("sem viagem marcada, diz isso", () => {
    const d = decidir("Quando é meu próximo voo?", e({ acao: "ver_viagens" }), contexto());
    expect(d).toMatchObject({ tipo: "resposta" });
    expect(JSON.stringify(d)).toMatch(/Não achei/);
  });
  it("gasto do mês e do ano, com a conta da tela Gastos", () => {
    const bs = [
      passagem("a", { amount_cents: 20000 }),
      passagem("b", { amount_cents: 15050, purchased_on: "2026-11-20" }),
      passagem("c", { amount_cents: 9900, purchased_on: "2026-12-01" }),
    ];
    const c = contexto([], [], bs);
    const texto = (periodo: string) =>
      JSON.stringify(decidir("Quanto gastei?", e({ acao: "ver_gastos", periodo }), c)).replace(
        /\u00a0/g,
        " ",
      );
    expect(texto("2026-11")).toContain("Novembro de 2026: R$ 350,50");
    expect(texto("2026")).toContain("2026: R$ 449,50");
    expect(texto("2026-10")).toMatch(/Nenhuma compra/);
    expect(decidir("Quanto gastei?", e({ acao: "ver_gastos", periodo: "novembro" }), c).tipo).toBe(
      "pergunta",
    );
  });
  it("mês dito na frase diferente do entendido vira pergunta", () => {
    const d = decidir(
      "Quanto gastei em novembro?",
      e({ acao: "ver_gastos", periodo: "2026-10" }),
      contexto(),
    );
    expect(d.tipo).toBe("pergunta");
  });
});

describe("exemplo 3: check-in", () => {
  const frase = "Já fiz o check-in";
  const amanha = trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH");
  const depois = trecho("f2", "b2", "2027-01-14T19:00", "CGH>SDU");
  it("anota no único voo com check-in aberto", () => {
    expect(decidir(frase, e({ acao: "checkin_feito" }), contexto([amanha, depois]))).toMatchObject({
      tipo: "checkin",
      flightId: "f1",
    });
  });
  it("dois abertos: pergunta qual", () => {
    const outro = trecho("f3", "b3", "2026-12-26T19:00", "CGH>SDU");
    const c = contexto([amanha, outro]);
    expect(decidir(frase, e({ acao: "checkin_feito" }), c).tipo).toBe("pergunta");
    // A escolha da IA sozinha não basta: a frase tem de dizer qual.
    const v2 = e({ acao: "checkin_feito", viagens: ["v2"] });
    expect(decidir(frase, v2, c)).toMatchObject({ tipo: "confirmar-checkin", flightId: "f3" });
    for (const qual of ["o das 19h", "da volta", "o das sete da noite"])
      expect(decidir(`${frase} ${qual}`, v2, c)).toMatchObject({ tipo: "checkin", flightId: "f3" });
    expect(decidir("o das 19h", v2, c, frase)).toMatchObject({ tipo: "checkin", flightId: "f3" });
    const v1 = e({ acao: "checkin_feito", viagens: ["v1"] });
    for (const qual of ["da volta", "o das 19h", "o das 7", "de amanhã"])
      expect(decidir(`${frase} ${qual}`, v1, c).tipo).toBe("confirmar-checkin");
  });
  it("check-in que ainda não abriu, ônibus e já feito não gravam", () => {
    const onibus = trecho("f4", "b4", "2026-12-26T07:00", "SDU>CGH", { airline: "BUS" });
    const feito = trecho("f5", "b5", "2026-12-26T07:00", "SDU>CGH", { checkin_done: true });
    for (const f of [depois, onibus, feito])
      expect(
        decidir(frase, e({ acao: "checkin_feito", viagens: ["v1"] }), contexto([f])).tipo,
      ).toBe("resposta");
    expect(decidir(frase, e({ acao: "checkin_feito" }), contexto()).tipo).toBe("resposta");
  });
});

describe("exemplo 4: comprei", () => {
  const frase = "Comprei ônibus para domingo às 18h, R$ 120";
  const compra = (x: Partial<Entendido> = {}) =>
    e({
      acao: "comprei",
      companhia: "BUS",
      valor: 120,
      comprados: [
        { origem: "SDU", destino: "CGH", partida: "2026-12-27T18:00", chegada: "", numero: "" },
      ],
      ...x,
    });
  it("mostra pronto, sem gravar", () => {
    const d = decidir(frase, compra(), contexto());
    expect(d).toMatchObject({
      tipo: "confirmar-compra",
      rascunho: {
        airline: "BUS",
        amount: "120,00",
        purchased_on: "2026-12-24",
        source: "text",
        status: "active",
      },
    });
    const texto = JSON.stringify(d).replace(/\u00a0/g, " ");
    for (const parte of ["Ônibus", "SDU → CGH", "27/12 às 18:00", "R$ 120,00"])
      expect(texto).toContain(parte);
  });
  it("dia da semana que não bate vira pergunta", () => {
    const d = decidir(
      frase,
      compra({
        comprados: [
          { origem: "SDU", destino: "CGH", partida: "2026-12-28T18:00", chegada: "", numero: "" },
        ],
      }),
      contexto(),
    );
    expect(d.tipo).toBe("pergunta");
  });
  it("sem valor, avisa que fica sem valor", () => {
    const d = decidir("Comprei ônibus para domingo às 18h", compra({ valor: null }), contexto());
    expect(d).toMatchObject({ tipo: "confirmar-compra", rascunho: { amount: "" } });
    expect(JSON.stringify(d)).toMatch(/sem valor/i);
  });
  it("sem hora, sem companhia ou no passado: pergunta", () => {
    const c = contexto();
    const t = (partida: string) => [
      { origem: "SDU", destino: "CGH", partida, chegada: "", numero: "" },
    ];
    expect(decidir("comprei ônibus", compra({ comprados: t("2026-12-27") }), c).tipo).toBe(
      "pergunta",
    );
    expect(decidir("comprei ônibus", compra({ comprados: [] }), c).tipo).toBe("pergunta");
    expect(decidir("comprei ônibus", compra({ comprados: t("2026-12-20T18:00") }), c).tipo).toBe(
      "pergunta",
    );
    expect(decidir("comprei uma passagem", compra({ companhia: "nao_dita" }), c).tipo).toBe(
      "pergunta",
    );
  });
  it("com milhas, o dinheiro são as taxas", () => {
    const d = decidir(
      "Comprei com 10 mil milhas e R$ 40",
      compra({ companhia: "AD", valor: 40, milhas: 10000 }),
      contexto(),
    );
    expect(d).toMatchObject({
      rascunho: { channel: "miles", miles: "10000", taxes: "40,00", amount: "" },
    });
  });
  it("a mesma viagem já cadastrada não entra de novo", () => {
    const c = contexto([trecho("f1", "b1", "2026-12-27T18:00", "SDU>CGH", { airline: "BUS" })]);
    const d = decidir(frase, compra(), c);
    expect(d.tipo).toBe("resposta");
    expect(JSON.stringify(d)).toMatch(/já está/);
  });
  it("valor impossível é recusado, não gravado como outra coisa", () => {
    for (const valor of [-5, 0])
      expect(decidir(frase, compra({ valor }), contexto()).tipo).toBe("pergunta");
  });
});

describe("exemplo 5: cancelei", () => {
  const c = () =>
    contexto([
      trecho("f1", "b1", "2027-01-14T19:00", "CGH>SDU"),
      trecho("f2", "b2", "2027-01-21T21:15", "CGH>SDU"),
    ]);
  it("mostra qual é e espera a confirmação", () => {
    const d = decidir("Cancelei o voo do dia 21", e({ acao: "cancelei", viagens: ["v2"] }), c());
    expect(d).toMatchObject({ tipo: "confirmar-cancelamento", bookingId: "b2" });
    expect(JSON.stringify(d)).toContain("21/01/2027 às 21:15");
  });
  it("outra data, mais de uma passagem ou nenhuma: pergunta", () => {
    for (const viagens of [["v1"], ["v1", "v2"], [], ["v9"]])
      expect(decidir("Cancelei o voo do dia 21", e({ acao: "cancelei", viagens }), c()).tipo).toBe(
        "pergunta",
      );
  });
  it("ida e volta na mesma passagem: diz que vale para a passagem inteira", () => {
    const junto = contexto([
      trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH"),
      trecho("f2", "b1", "2027-01-14T19:00", "CGH>SDU"),
    ]);
    const d = decidir("Cancelei o voo do dia 14", e({ acao: "cancelei", viagens: ["v2"] }), junto);
    expect(d).toMatchObject({ tipo: "confirmar-cancelamento", bookingId: "b1" });
    const texto = JSON.stringify(d);
    expect(texto).toContain("11/01/2027");
    expect(texto).toMatch(/passagem inteira/);
  });
});

describe("exemplo 5, ida já feita", () => {
  it("não cancela a passagem inteira quando um trecho já aconteceu", () => {
    const c = contexto([
      trecho("f1", "b1", "2026-12-20T18:00", "SDU>CGH"),
      trecho("f2", "b1", "2027-01-14T19:00", "CGH>SDU"),
    ]);
    const d = decidir("Cancelei a volta", e({ acao: "cancelei", viagens: ["v1"] }), c);
    expect(d).toMatchObject({ tipo: "resposta", link: { href: "/app/passagens/b1/editar" } });
  });
});

describe("exemplo 6: preço-alvo", () => {
  it("mostra o alvo de antes e o novo", () => {
    const d = decidir(
      "Avisa se a volta baixar de R$ 250",
      e({ acao: "preco_alvo", monitores: ["m2"], valor: 250 }),
      contexto(),
    );
    expect(d).toMatchObject({ tipo: "confirmar-alvo", ids: ["para-rio"], cents: 25000 });
    const texto = JSON.stringify(d).replace(/\u00a0/g, " ");
    expect(texto).toContain("CGH → SDU");
    expect(texto).toMatch(/R\$ 300.*R\$ 250/);
  });
  it("sem valor, valor impossível ou monitor desconhecido: pergunta", () => {
    const c = contexto();
    for (const x of [
      { monitores: ["m2"], valor: null },
      { monitores: ["m2"], valor: 0 },
      { monitores: [], valor: 250 },
      { monitores: ["m7"], valor: 250 },
    ])
      expect(decidir("Avisa se baixar", e({ acao: "preco_alvo", ...x }), c).tipo).toBe("pergunta");
  });
  it("sem nenhum monitor, leva à tela que cria", () => {
    const c = { ...contexto(), monitores: [] };
    expect(
      decidir("Avisa se baixar de 250", e({ acao: "preco_alvo", valor: 250 }), c),
    ).toMatchObject({
      tipo: "resposta",
      link: { href: "/app/monitor/novo" },
    });
  });
});

describe("exemplos 7 e 8: dúvida e limites", () => {
  it("a pergunta do modelo só passa se for mesmo uma pergunta", () => {
    const c = contexto();
    expect(
      decidir("cancelei", e({ acao: "perguntar", pergunta: "Qual das duas viagens?" }), c),
    ).toEqual({
      tipo: "pergunta",
      texto: "Qual das duas viagens?",
    });
    const falsa = decidir(
      "cancelei",
      e({ acao: "perguntar", pergunta: "Pronto, cancelei seu voo." }),
      c,
    );
    expect(falsa).toMatchObject({ tipo: "pergunta" });
    expect(JSON.stringify(falsa)).not.toMatch(/Pronto/);
  });
  it("comprar, apagar e cancelar na companhia: recusa, sem gravar", () => {
    const d = decidir(
      "Compra um voo para mim",
      e({ acao: "fora_do_alcance", tela: "passagens" }),
      contexto(),
    );
    expect(d).toMatchObject({ tipo: "resposta", link: { href: "/app/passagens" } });
  });
  it("não entendi vira pergunta", () => {
    expect(decidir("asdf", e({}), contexto()).tipo).toBe("pergunta");
  });
});

describe("o que vai para a IA", () => {
  it("datas, rotas e alvos; nunca localizador, passageiro, vendedor nem valor pago", () => {
    const texto = JSON.stringify(
      paraOModelo(contexto([trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH")])),
    );
    expect(texto).toContain("SDU");
    expect(texto).toContain("seg 11/01/2027");
    for (const segredo of ["TESTE1", "Pessoa Fictícia", "Loja Secreta", "20000", "200,00", "b1"])
      expect(texto).not.toContain(segredo);
  });
});

// Achados da auditoria independente de 24/12: a IA erra e o app tem de segurar.
describe("a IA aponta errado", () => {
  const dia = (now: string) => contexto([], [], [], now);
  const naoViajo = (frase: string, data: string, c = contexto(), antes = "") =>
    decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, data) }), c, antes).tipo;

  it("mês que vem é o mês seguinte ao de hoje", () => {
    const frase = "Não viajo na semana do dia 14 do mês que vem";
    expect(naoViajo(frase, "2027-01-14")).toBe("marcar");
    expect(naoViajo(frase, "2027-02-14")).toBe("pergunta");
    const janeiro = dia("2027-01-02T15:00:00Z");
    expect(naoViajo(frase, "2027-02-14", janeiro)).toBe("marcar");
    expect(naoViajo(frase, "2027-01-14", janeiro)).toBe("pergunta");
  });
  it("reconhece o dia por extenso, sem a palavra dia e com mês abreviado", () => {
    for (const frase of [
      "não viajo na semana do dia quatorze",
      "não viajo na semana do 14",
      "não viajo na semana de 14 de jan",
      "não viajo na semana de quatorze de janeiro",
    ]) {
      expect(naoViajo(frase, "2027-01-14")).toBe("marcar");
      expect(naoViajo(frase, "2027-01-21")).toBe("pergunta");
    }
    expect(naoViajo("não viajo na semana do dia vinte e um", "2027-01-21")).toBe("marcar");
    expect(naoViajo("não viajo na semana do dia vinte e um", "2027-01-20")).toBe("marcar");
    expect(naoViajo("não viajo na semana do dia vinte e um", "2027-01-14")).toBe("pergunta");
  });
  it("esta semana e a que vem", () => {
    expect(naoViajo("não viajo semana que vem", "2026-12-28")).toBe("marcar");
    expect(naoViajo("não viajo semana que vem", "2027-01-04")).toBe("pergunta");
    expect(naoViajo("não viajo nesta semana", "2026-12-28")).toBe("pergunta");
  });
  it("sem data reconhecida, mostra a semana e espera o toque", () => {
    expect(naoViajo("não viajo na semana do carnaval", "2027-02-09")).toBe("confirmar-semana");
    expect(naoViajo("não viajo na primeira semana de fevereiro", "2027-02-02")).toBe(
      "confirmar-semana",
    );
    expect(naoViajo("não viajo na primeira semana de fevereiro", "2027-01-05")).toBe("pergunta");
  });
  it("duas semanas na frase: mostra a que vai marcar e espera o toque", () => {
    for (const frase of ["não viajo nas semanas do dia 14 e do dia 21", "não viajo dias 14 e 21"])
      expect(naoViajo(frase, "2027-01-14")).toBe("confirmar-semana");
    expect(naoViajo("não viajo dias 14 e 15", "2027-01-14")).toBe("confirmar-semana");
  });
  it("responder à pergunta com o dia ou o mês resolve", () => {
    const antes = "não viajo na semana do dia 14";
    expect(naoViajo("14/02", "2027-02-14", contexto(), antes)).toBe("marcar");
    expect(naoViajo("a de fevereiro", "2027-02-14", contexto(), antes)).toBe("marcar");
  });
  it("voltar a viajar sem dizer a semana espera o toque", () => {
    const marca = (id: string, d: string) => ({
      id,
      de: "Rio de Janeiro",
      para: "São Paulo",
      dia: d,
    });
    const vou = (c: ReturnType<typeof contexto>) =>
      decidir("vou viajar sim", e({ acao: "vou_viajar", semana: semanaDe(c, "2027-01-14") }), c);
    const [a, b] = [marca("m1", "2027-01-10"), marca("m2", "2027-01-17")];
    expect(vou(contexto([], [a])).tipo).toBe("confirmar-desmarcar");
    expect(vou(contexto([], [a, b])).tipo).toBe("confirmar-desmarcar");
  });
  it("check-in da volta não é anotado na ida, mesmo com um só aberto", () => {
    const c = contexto([trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH")]);
    expect(decidir("Já fiz o check-in da volta", e({ acao: "checkin_feito" }), c).tipo).toBe(
      "confirmar-checkin",
    );
  });

  const comprei = e({
    acao: "comprei",
    companhia: "AD",
    valor: 300,
    comprados: [
      { origem: "SDU", destino: "CGH", partida: "2027-01-14T18:00", chegada: "", numero: "" },
    ],
  });
  it("outra moeda nunca vira reais", () => {
    for (const valor of ["300 dólares", "US$ 300", "€ 300", "300 euros"]) {
      expect(decidir(`Comprei Azul dia 14 às 18h, ${valor}`, comprei, contexto())).toMatchObject({
        tipo: "resposta",
        link: { href: "/app/passagens/nova" },
      });
      expect(
        decidir(
          `Avisa abaixo de ${valor}`,
          e({ acao: "preco_alvo", monitores: ["m2"], valor: 300 }),
          contexto(),
        ).tipo,
      ).toBe("pergunta");
    }
  });
  it("comprei ontem: a compra é de ontem", () => {
    const d = decidir(
      "Comprei ontem Azul dia 14 às 18h, R$ 300",
      comprei,
      dia("2027-01-01T15:00:00Z"),
    );
    expect(d).toMatchObject({ rascunho: { purchased_on: "2026-12-31" } });
    expect(JSON.stringify(d)).toContain("ontem, 31/12");
  });

  const gasto = (frase: string, periodo: string, c: ReturnType<typeof contexto>, antes = "") =>
    JSON.stringify(decidir(frase, e({ acao: "ver_gastos", periodo }), c, antes)).replace(
      /\u00a0/g,
      " ",
    );
  it("compra em outra moeda aparece fora da soma", () => {
    const fora = passagem("d", { amount_cents: 50000, currency: "USD" });
    const so = gasto("Quanto gastei em novembro?", "2026-11", contexto([], [], [fora]));
    expect(so).toMatch(/Nenhuma compra em reais em novembro de 2026.*Fora da soma.*500,00/);
    const mista = gasto(
      "Quanto gastei em novembro?",
      "2026-11",
      contexto([], [], [fora, passagem("a")]),
    );
    expect(mista).toMatch(/R\$ 200,00.*Fora da soma.*500,00/);
  });
  it("período diferente do dito vira pergunta; tipo e companhia ganham aviso", () => {
    const c = contexto([], [], [passagem("a")]);
    expect(gasto("Quanto gastei em novembro de 2025?", "2026-11", c)).toContain('"pergunta"');
    expect(gasto("Quanto gastei em novembro?", "2025-11", c)).toContain('"pergunta"');
    expect(gasto("Quanto gastei mês passado?", "2026-12", c)).toContain('"pergunta"');
    expect(gasto("Quanto gastei mês passado?", "2026-11", c)).toContain("R$ 200,00");
    const dois = "Quanto gastei em novembro e dezembro?";
    expect(gasto(dois, "2026-11", c)).toContain('"pergunta"');
    expect(gasto("o ano de 2026", "2026", c, dois)).toContain("R$ 200,00");
    expect(gasto("Quanto gastei com ônibus em novembro?", "2026-11", c)).toMatch(/não separo/);
  });

  it("viagem em outro dia, ou que já decolou, não responde a pergunta", () => {
    const c = contexto([
      trecho("f0", "b0", "2026-12-24T11:30", "SDU>CGH", {
        arrives_at: new Date("2026-12-24T12:35:00-03:00").toISOString(),
      }),
      trecho("f1", "b1", "2027-01-04T07:00", "SDU>CGH"),
      trecho("f2", "b2", "2027-01-13T07:00", "SDU>CGH"),
    ]);
    const ver = (frase: string, ...viagens: string[]) =>
      decidir(frase, e({ acao: "ver_viagens", viagens }), c);
    for (const v of [["v2"], ["v3"], []])
      expect(ver("Que horas é meu voo do dia 13?", ...v)).toMatchObject({
        linhas: [expect.stringContaining("13/01/2027")],
      });
    for (const v of [["v1"], ["v2"], []])
      expect(ver("Quando é meu próximo voo?", ...v)).toMatchObject({
        linhas: [expect.stringContaining("04/01/2027")],
      });
    // Outro que não o primeiro (ex.: "para Salvador"): diz também o que vem antes.
    expect(ver("Quando é meu próximo voo?", "v3")).toMatchObject({
      linhas: [
        expect.stringContaining("13/01/2027"),
        expect.stringMatching(/^Antes dela.*04\/01\/2027.*, (Azul|Gol|LATAM|Ônibus)/),
      ],
    });
    expect(ver("Tenho voo dia 15?", "v1")).toMatchObject({
      texto: expect.stringMatching(/Não achei/),
    });
  });
  it("lista longa aparece inteira, ou diz quantas faltam", () => {
    const voos = Array.from({ length: 14 }, (_, i) =>
      trecho(`f${i}`, `b${i}`, `2027-01-${String(i + 10)}T07:00`, "SDU>CGH"),
    );
    const viagens = voos.map((_, i) => `v${i + 1}`);
    const d = decidir("Quais viagens tenho?", e({ acao: "ver_viagens", viagens }), contexto(voos));
    expect(d).toMatchObject({ linhas: expect.arrayContaining(["E mais 2, em Passagens."]) });
  });
  it("não cancela a passagem inteira com a ida no ar", () => {
    const c = contexto([
      trecho("f1", "b1", "2026-12-24T11:30", "SDU>CGH", {
        arrives_at: new Date("2026-12-24T12:35:00-03:00").toISOString(),
      }),
      trecho("f2", "b1", "2026-12-28T19:00", "CGH>SDU"),
    ]);
    expect(decidir("Cancelei a volta", e({ acao: "cancelei", viagens: ["v2"] }), c).tipo).toBe(
      "resposta",
    );
  });
});

// Achados da segunda conferência independente (24/12): 132 frases do dia a dia.
describe("frases do dia a dia", () => {
  const naoViajo = (frase: string, data: string, x: Partial<Entendido> = {}, c = contexto()) =>
    decidir(frase, e({ acao: "nao_viajo", semana: semanaDe(c, data), ...x }), c);

  it("a ida ou a volta que a pessoa disse vale mais que a da IA", () => {
    const so = { tipo: "confirmar-semana", trechos: [{ dia: "2027-01-14" }] };
    expect(
      naoViajo("não vou precisar da volta na semana do dia 14", "2027-01-14", {
        trechos: "os_dois",
      }),
    ).toMatchObject(so);
    expect(
      naoViajo("não volto na semana do dia 14", "2027-01-14", { trechos: "os_dois" }).tipo,
    ).toBe("confirmar-semana");
    expect(naoViajo("não viajo na semana do dia 14", "2027-01-14", { trechos: "ida" }).tipo).toBe(
      "confirmar-semana",
    );
  });
  it("frase que afirma ou pergunta não grava na hora", () => {
    expect(naoViajo("vou viajar sim na semana do dia 14", "2027-01-14").tipo).toBe(
      "confirmar-semana",
    );
    expect(naoViajo("não viajo na semana do dia 14?", "2027-01-14").tipo).toBe("confirmar-semana");
    const marcada = contexto(
      [],
      [{ id: "m1", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-10" }],
    );
    const vou = e({ acao: "vou_viajar", semana: semanaDe(marcada, "2027-01-14") });
    expect(decidir("não viajo na semana do dia 14", vou, marcada).tipo).toBe("confirmar-desmarcar");

    const c = contexto([trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH")]);
    const feito = e({ acao: "checkin_feito", viagens: ["v1"] });
    expect(decidir("Ainda não fiz o check-in", feito, c).tipo).toBe("resposta");
    expect(decidir("Já fiz o check-in?", feito, c).tipo).toBe("confirmar-checkin");
  });
  it("de segunda a domingo: mostra a semana, em vez de recusar", () => {
    expect(naoViajo("não viajo na semana de 11 a 17 de janeiro", "2027-01-11").tipo).toBe(
      "confirmar-semana",
    );
  });
  it("frase antiga só vale para o mesmo pedido", () => {
    const antes = { frase: "Cancelei o voo do dia 14", acao: "cancelei" };
    expect(antesQueVale(antes, "cancelei")).toBe(antes.frase);
    expect(antesQueVale(antes, "nao_viajo")).toBe("");
    const duvida = { ...antes, acao: "perguntar" };
    expect(antesQueVale(duvida, "comprei")).toBe(antes.frase);
    expect(antesQueVale(duvida, "nao_viajo")).toBe("");
    expect(antesQueVale(undefined, "comprei")).toBe("");
  });

  it("check-in: companhia, hoje e a manhã", () => {
    const c = contexto([
      trecho("f1", "b1", "2026-12-24T20:00", "CGH>SDU", { airline: "LA" }),
      trecho("f2", "b2", "2026-12-25T07:15", "SDU>CGH", { airline: "AD" }),
    ]);
    const diz = (frase: string, v: string) =>
      decidir(frase, e({ acao: "checkin_feito", viagens: [v] }), c).tipo;
    for (const [frase, certo, errado] of [
      ["Já fiz o check-in da Latam", "v1", "v2"],
      ["Já fiz o check-in do voo de hoje", "v1", "v2"],
      ["Já fiz o check-in do voo das 7", "v2", "v1"],
      ["Já fiz o check-in do voo das 07:15h", "v2", "v1"],
    ]) {
      expect(diz(frase, certo)).toBe("checkin");
      expect(diz(frase, errado)).toBe("confirmar-checkin");
    }
  });
  it("dois passageiros no mesmo voo: a escolha da IA espera o toque", () => {
    const c = contexto([
      trecho("f1", "b1", "2026-12-25T20:00", "CGH>SDU"),
      trecho("f2", "b1", "2026-12-25T20:00", "CGH>SDU"),
    ]);
    expect(
      decidir("fiz o de 25/12 às 20h", e({ acao: "checkin_feito", viagens: ["v2"] }), c),
    ).toMatchObject({ tipo: "confirmar-checkin", flightId: "f2" });
  });

  const tres = () =>
    contexto([
      trecho("f0", "b0", "2026-12-24T20:00", "CGH>SDU"),
      trecho("f1", "b1", "2027-01-11T07:00", "SDU>CGH"),
      trecho("f2", "b1", "2027-01-14T19:00", "CGH>SDU"),
      trecho("f3", "b3", "2027-01-21T19:00", "CGH>SDU"),
    ]);
  it("pergunta com dois dias, intervalo, hoje ou semana acha as viagens", () => {
    const ver = (frase: string, ...viagens: string[]) =>
      decidir(frase, e({ acao: "ver_viagens", viagens }), tres());
    for (const frase of [
      "Que voos tenho nos dias 11 e 14?",
      "Quais viagens tenho de 10 a 15 de janeiro?",
      "Quais viagens tenho do dia 10 ao dia 15?",
      "Que voos tenho na semana do dia 14?",
      "Que horas são meus voos de segunda e quinta?",
    ])
      expect(ver(frase, "v2", "v3")).toMatchObject({
        linhas: [expect.stringContaining("11/01"), expect.stringContaining("14/01")],
      });
    expect(ver("Que voos tenho na semana do dia 14?", "v4")).toMatchObject({
      linhas: [expect.stringContaining("11/01"), expect.stringContaining("14/01")],
    });
    expect(ver("Tenho voo hoje ou amanhã?", "v1")).toMatchObject({
      linhas: [expect.stringContaining("24/12")],
    });
  });
  it("cancelamento pela semana ou com dois dias mostra a passagem", () => {
    for (const frase of [
      "Cancelei o voo da semana do dia 14",
      "Cancelei os voos do dia 11 e do dia 14",
    ])
      expect(decidir(frase, e({ acao: "cancelei", viagens: ["v2", "v3"] }), tres())).toMatchObject({
        tipo: "confirmar-cancelamento",
        bookingId: "b1",
      });
  });

  it("compra com a data da compra ou outro número na frase: mostra e pede para conferir", () => {
    const compra = (frase: string, partida: string) =>
      JSON.stringify(
        decidir(
          frase,
          e({
            acao: "comprei",
            companhia: "AD",
            valor: 300,
            comprados: [{ origem: "SDU", destino: "CGH", partida, chegada: "", numero: "" }],
          }),
          contexto(),
        ),
      );
    for (const [frase, partida] of [
      ["Comprei Azul dia 14, 7 da manhã, 300 reais", "2027-01-14T07:00"],
      ["Comprei Azul para o dia 14, 2 passagens, às 7h, 300 reais", "2027-01-14T07:00"],
      ["Comprei dia 20 Azul para domingo às 18h", "2026-12-27T18:00"],
      ["Comprei a ida da semana do dia 14, segunda às 7h, Azul", "2027-01-11T07:00"],
    ])
      expect(compra(frase, partida)).toMatch(/confirmar-compra.*confira o dia da viagem/);
    expect(
      compra("Comprei na sexta a passagem de domingo, Azul às 18h", "2026-12-27T18:00"),
    ).toMatch(/confirmar-compra/);
  });
  it("gasto de um pedaço do mês avisa que o total é do mês inteiro", () => {
    const d = decidir(
      "Quanto gastei esta semana?",
      e({ acao: "ver_gastos", periodo: "2026-12" }),
      contexto([], [], [passagem("a", { purchased_on: "2026-12-02" })]),
    );
    expect(JSON.stringify(d)).toMatch(/total de dezembro de 2026 inteiro/);
  });
});

// Achados da terceira conferência independente (24/12): só o pedido claro grava na hora.
describe("na hora, só o pedido claro", () => {
  const c = contexto([trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH")]);
  it("falar do check-in não é dizer que fez", () => {
    for (const frase of [
      "quero fazer o check-in",
      "preciso fazer o check-in do voo de sábado",
      "faz o check-in pra mim",
      "esqueci de fazer o check-in",
      "tentei fazer o check-in e deu erro",
      "desfaz o check-in",
      "quando abre o check-in do voo de sábado",
      "já fiz o check-in do voo pro Rio",
      "fiz o check-in errado",
    ])
      expect(decidir(frase, e({ acao: "checkin_feito" }), c).tipo).toBe("confirmar-checkin");
    for (const frase of ["Já fiz o check-in", "fiz check in do voo de sábado", "check-in feito"])
      expect(decidir(frase, e({ acao: "checkin_feito" }), c).tipo).toBe("checkin");
  });
  it("um não solto na frase, um intervalo ou outra oração esperam o toque", () => {
    const semana = semanaDe(c, "2027-01-14");
    const tipo = (frase: string) => decidir(frase, e({ acao: "nao_viajo", semana }), c).tipo;
    for (const frase of [
      "não comprei a passagem da semana do dia 14",
      "não esquece que eu viajo na semana do dia 14",
      "na semana do dia 14 viajo sem mala",
      "não viajo dia 14, viajo dia 15",
      "não viajo dia 14 mas viajo dia 15",
      "não viajo de avião na semana do dia 14, vou de ônibus",
      "não viajo depois do dia 14",
      "não viajo a partir do dia 14",
      "não viajo até o dia 14",
      "não viajo de 10 a 15 de janeiro",
    ])
      expect([frase, tipo(frase)]).toEqual([frase, "confirmar-semana"]);
    for (const frase of [
      "Não viajo na semana do dia 14",
      "não vou viajar na semana do dia 14 de janeiro",
      "na semana do dia 14 eu não vou",
      "Não viajo na semana de 14/01.",
    ])
      expect([frase, tipo(frase)]).toEqual([frase, "marcar"]);
  });
  it("segunda semana, duas semanas e hora de chegada não escondem viagem", () => {
    const v = contexto([
      trecho("f1", "b1", "2026-12-24T20:00", "CGH>SDU"),
      trecho("f2", "b2", "2026-12-27T19:00", "SDU>CGH"),
      trecho("f3", "b3", "2027-01-11T07:00", "SDU>CGH"),
      trecho("f4", "b4", "2027-01-14T19:00", "CGH>SDU"),
    ]);
    const linhas = (frase: string, ...viagens: string[]) => {
      const d = decidir(frase, e({ acao: "ver_viagens", viagens }), v);
      return "linhas" in d ? d.linhas.length : d.tipo;
    };
    expect(linhas("Quais voos tenho na segunda semana de janeiro?", "v3", "v4")).toBe(2);
    expect(linhas("Quais voos tenho na segunda quinzena de janeiro?", "v4")).toBe(1);
    expect(linhas("Quais voos tenho esta semana e na próxima?", "v1", "v2")).toBe(2);
    expect(linhas("Que voo chega às 20h dia 14?", "v4")).toBe(1);
  });
  // Achados da quarta conferência.
  it("recusar um voo, um horário ou uma companhia não é recusar a semana", () => {
    const semana = semanaDe(c, "2027-01-14");
    for (const frase of [
      "não viajo de Azul na semana do dia 14",
      "não vou no voo da Gol do dia 14",
      "não vou no voo das 7h do dia 14",
      "não viajo dia 14 de manhã",
      "não viajo segunda dia 14",
      "não vou dia 14, dia 15",
    ])
      expect([frase, decidir(frase, e({ acao: "nao_viajo", semana }), c).tipo]).toEqual([
        frase,
        "confirmar-semana",
      ]);
  });
  it("check-in: exige a palavra, e o turno tem de bater", () => {
    for (const frase of ["já fiz o voo de sábado", "já fiz", "já fiz o check-in do voo da noite"])
      expect(decidir(frase, e({ acao: "checkin_feito" }), c).tipo).toBe("confirmar-checkin");
    expect(decidir("já fiz o check-in do voo da manhã", e({ acao: "checkin_feito" }), c).tipo).toBe(
      "checkin",
    );
  });
  // Achados da quinta conferência.
  it("a hora em que fez o check-in não escolhe o voo", () => {
    const dois = contexto([
      trecho("f1", "b1", "2026-12-25T07:00", "SDU>CGH"),
      trecho("f2", "b2", "2026-12-25T19:00", "CGH>SDU"),
    ]);
    for (const frase of [
      "Fiz o check-in hoje de manhã",
      "Fiz o check-in de manhã",
      "já fiz o check-in hoje à noite",
      "fiz o check-in hoje às 10h",
    ])
      for (const viagens of [[], ["v1"]])
        expect(decidir(frase, e({ acao: "checkin_feito", viagens }), dois).tipo).not.toBe(
          "checkin",
        );
    expect(
      decidir("já fiz o check-in do voo da manhã", e({ acao: "checkin_feito" }), dois),
    ).toMatchObject({ tipo: "checkin", flightId: "f1" });
  });
  it("a ida ou a volta dita antes continua valendo na resposta", () => {
    const semana = semanaDe(c, "2027-01-14");
    const x = { acao: "nao_viajo" as const, semana };
    const so = [{ dia: "2027-01-14" }];
    expect(
      decidir("semana do dia 14", e({ ...x, trechos: "os_dois" }), c, "Não viajo na volta"),
    ).toMatchObject({ tipo: "confirmar-semana", trechos: so });
    expect(
      decidir("semana do dia 14", e({ ...x, trechos: "volta" }), c, "Não viajo na volta"),
    ).toMatchObject({ tipo: "marcar", trechos: so });
    expect(
      decidir("janeiro", e({ ...x, trechos: "os_dois" }), c, "Não viajo na volta do dia 14"),
    ).toMatchObject({ tipo: "confirmar-semana", trechos: so });
  });
  it("próxima viagem não é a semana que vem", () => {
    const v = contexto([
      trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH"),
      trecho("f2", "b2", "2026-12-28T07:00", "SDU>CGH"),
    ]);
    for (const frase of ["Quando é minha próxima viagem?", "Que horas é a próxima ida?"])
      expect(decidir(frase, e({ acao: "ver_viagens", viagens: ["v1"] }), v)).toMatchObject({
        texto: "Esta é a viagem:",
        linhas: [expect.stringContaining("26/12")],
      });
  });
  it("a IA não achou: o app não afirma que é outra", () => {
    for (const frase of [
      "Quando é meu próximo voo para Salvador?",
      "Tenho voo para Salvador dia 26?",
    ])
      expect(decidir(frase, e({ acao: "ver_viagens" }), c)).toMatchObject({
        texto: expect.stringMatching(/^Não achei/),
      });
  });
  it("que horas chego: diz a chegada, ou que ela não está cadastrada", () => {
    const d = (f: Partial<FlightRow>) =>
      JSON.stringify(
        decidir(
          "Que horas chego dia 26?",
          e({ acao: "ver_viagens", viagens: ["v1"] }),
          contexto([trecho("f1", "b1", "2026-12-26T07:00", "SDU>CGH", f)]),
        ),
      );
    expect(d({})).toContain("hora de saída");
    expect(d({ arrives_at: "2026-12-26T11:05:00Z" })).toMatch(/Chega .*08:05/);
  });
  it("gasto de um semestre avisa que o total é do ano inteiro", () => {
    const d = decidir(
      "Quanto gastei no primeiro semestre?",
      e({ acao: "ver_gastos", periodo: "2026" }),
      contexto([], [], [passagem("a")]),
    );
    expect(JSON.stringify(d)).toMatch(/total de 2026 inteiro/);
  });
});

describe("a viagem na resposta", () => {
  const f = {
    origin: "SDU",
    destination: "CGH",
    departs_at: "2027-01-03T21:00:00Z",
    airline: "AD",
    flight_number: "6406",
  };
  it.each([
    ["2026-12-24T12:00:00Z", "dom., 03/01/2027", "Daqui a 10 dias"],
    ["2027-01-02T12:00:00Z", "dom., 03/01", "Amanhã"],
    ["2027-01-03T12:00:00Z", "dom., 03/01", "Hoje"],
    ["2027-01-03T21:30:00Z", "dom., 03/01", "Já saiu"],
    ["2027-01-04T04:00:00Z", "dom., 03/01", "Já saiu"],
  ])("em %s: %s, %s", (now, dia, falta) => {
    expect(viagem(f, now)).toMatchObject({ dia, hora: "18:00", rota: "SDU → CGH", falta });
  });
});
