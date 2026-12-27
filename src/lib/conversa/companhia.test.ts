import { describe, expect, it } from "vitest";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { atrasoDito } from "./atraso";
import { cancelouQuem } from "./companhia";
import { montarContexto } from "./contexto";
import { antesQueVale, decidir } from "./decidir";
import { entendidoSchema, type Entendido } from "./schema";

// Linhas 12, 14, 17 e 18 da tabela aprovada pelo dono em 24/12/2026 ("Compra protegida").
// Hoje é quinta, 14/01/2027; o voo é às 19h, de Congonhas para o Santos Dumont.
const passagem = (id: string): BookingRow => ({
  id,
  locator: "TESTE1",
  airline: "AD",
  seller: "",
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
});
const voo = (id: string, local: string, extra: Partial<FlightRow> = {}): FlightRow => ({
  id,
  booking_id: `b-${id}`,
  airline: "AD",
  flight_number: "6406",
  origin: "CGH",
  destination: "SDU",
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: "Pessoa Fictícia",
  checkin_done: false,
  ...extra,
});
const HOJE = voo("hoje", "2027-01-14T19:00");
const DEPOIS = voo("depois", "2027-01-21T21:15");
const contexto = (voos = [HOJE, DEPOIS], hora = "18:00") =>
  montarContexto({
    now: new Date(`2027-01-14T${hora}:00-03:00`).toISOString(),
    timeZone: "America/Sao_Paulo",
    bookings: voos.map((v) => passagem(v.booking_id)),
    flights: voos,
    semanas: null,
    rotina: null,
    monitores: [],
    meses: [],
  });
const e = (acao: Entendido["acao"], ...viagens: string[]): Entendido =>
  entendidoSchema.parse({
    acao,
    viagens,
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
  });
const ajudaDe = (id: string, resto: string) => ({
  tipo: "resposta",
  link: { href: `/app/passagens/b-${id}?ajuda=1&voo=${id}&caso=${resto}` },
});

describe("linha 12: a companhia cancelou", () => {
  it("no dia, mostra as três saídas e leva ao pedido pronto", () => {
    const d = decidir("Cancelaram meu voo", e("cancelaram_voo", "v1"), contexto());
    expect(d).toMatchObject(ajudaDe("hoje", "cancelado"));
    const texto = JSON.stringify(d);
    expect(texto).toContain("Outro voo, sem pagar nada");
    expect(texto).toContain("Todo o dinheiro de volta");
    expect(texto).toContain("Outro transporte");
  });
  it("a hora da saída já passou: ainda é o voo de hoje, mesmo que a IA aponte o próximo", () => {
    const c = contexto([HOJE, DEPOIS], "20:30");
    expect(c.viagens.map((f) => f.id)).toEqual(["depois"]);
    expect(decidir("Cancelaram meu voo", e("cancelaram_voo", "v1"), c)).toMatchObject(
      ajudaDe("hoje", "cancelado"),
    );
  });
  it("a data dita manda; sem data e sem voo hoje, pergunta", () => {
    expect(
      decidir("A Azul cancelou o voo do dia 21", e("cancelaram_voo", "v2"), contexto()),
    ).toMatchObject(ajudaDe("depois", "cancelado"));
    const outros = contexto([DEPOIS, voo("fim", "2027-01-28T19:00")]);
    expect(decidir("Cancelaram meu voo", e("cancelaram_voo", "v1"), outros).tipo).toBe("pergunta");
    expect(decidir("Cancelaram meu voo", e("cancelaram_voo"), contexto([DEPOIS]))).toMatchObject(
      ajudaDe("depois", "cancelado"),
    );
  });
  it("dois voos hoje: pergunta qual; com a hora, sabe", () => {
    const c = contexto([voo("cedo", "2027-01-14T18:40"), HOJE], "18:00");
    expect(decidir("Cancelaram meu voo", e("cancelaram_voo", "v1"), c).tipo).toBe("pergunta");
    expect(decidir("Cancelaram o voo das 19h", e("cancelaram_voo", "v2"), c)).toMatchObject(
      ajudaDe("hoje", "cancelado"),
    );
  });
  it("passagem que a pessoa já cancelou no app não conta", () => {
    const c = montarContexto({
      ...contexto(),
      timeZone: "America/Sao_Paulo",
      bookings: [{ ...passagem("b-hoje"), status: "cancelled" }],
      flights: [HOJE],
    });
    expect(decidir("Cancelaram meu voo", e("cancelaram_voo"), c)).toMatchObject({
      tipo: "resposta",
      texto: expect.stringContaining("Não achei"),
    });
  });
});

describe("linha 14: atraso contado ao app", () => {
  it("mais de 4 horas: as mesmas saídas do cancelamento", () => {
    expect(decidir("Meu voo atrasou 5 horas", e("voo_atrasou", "v1"), contexto())).toMatchObject(
      ajudaDe("hoje", "atrasado&minutos=300"),
    );
    expect(decidir("Meu voo atrasou para 23h30", e("voo_atrasou", "v1"), contexto())).toMatchObject(
      ajudaDe("hoje", "atrasado&minutos=270"),
    );
  });
  it("mostra o que entendeu", () => {
    for (const [dito, lido] of [
      ["mais de 4 horas", "Entendi: mais de 4 horas de atraso."],
      ["quase 4 horas", "Entendi: quase 4 horas de atraso."],
      ["1 hora e meia", "Entendi: 1 hora e 30 minutos de atraso."],
    ])
      expect(decidir(`Meu voo atrasou ${dito}`, e("voo_atrasou", "v1"), contexto())).toMatchObject({
        texto: expect.stringContaining(lido),
      });
  });
  it("até 4 horas: só a comida, sem oferecer outro voo", () => {
    const texto = JSON.stringify(
      decidir("Meu voo atrasou 3 horas", e("voo_atrasou", "v1"), contexto()),
    );
    expect(texto).toContain("Mais de 2 horas de espera: comida.");
    expect(texto).not.toContain("Todo o dinheiro de volta");
  });
  it("sem dizer quanto, pergunta; a resposta curta basta", () => {
    const d = decidir("Meu voo atrasou", e("voo_atrasou", "v1"), contexto());
    expect(d).toMatchObject({ tipo: "pergunta", texto: expect.stringMatching(/quanto/i) });
    expect(decidir("5 horas", e("voo_atrasou", "v1"), contexto(), "Meu voo atrasou")).toMatchObject(
      ajudaDe("hoje", "atrasado&minutos=300"),
    );
  });
  it("avisado dias antes é mudança de horário (linhas 15 e 16)", () => {
    const para = encodeURIComponent(new Date("2027-01-21T23:15:00-03:00").toISOString());
    expect(
      decidir("O voo do dia 21 atrasou 2 horas", e("voo_atrasou", "v2"), contexto()),
    ).toMatchObject(ajudaDe("depois", `mudou&para=${para}`));
    const pouco = decidir("O voo do dia 21 atrasou 20 minutos", e("voo_atrasou", "v2"), contexto());
    expect(JSON.stringify(pouco)).not.toContain("dinheiro de volta");
  });
});

describe("quanto atrasou, lido sem IA", () => {
  it.each<[string, number | null]>([
    ["atrasou 5 horas", 300],
    ["atrasou cinco horas", 300],
    ["atrasou uma hora", 60],
    ["atrasou meia hora", 30],
    ["atrasou 4 horas e meia", 270],
    ["atrasou 1h30", 90],
    ["atrasou 2 horas e 15 minutos", 135],
    ["atrasou 40 min", 40],
    ["atrasou mais de 4 horas", 241],
    ["passou das 19h para as 23h30", 270],
    ["agora só sai às 22:00", 180],
    ["atrasou para 1h", 360],
    ["só sai amanhã às 7h", 720],
    ["o voo das 19h atrasou", null],
    ["atrasou muito", null],
    // 9h pode ser 21h de hoje ou 9h de amanhã.
    ["atrasou para as 9h", null],
    ["atrasou para as 9h da noite", 120],
    // Auditoria de 25/12: a hora do relógio não é o tamanho do atraso.
    ["20h30", 90],
    ["20:30", 90],
    ["às 20h30", 90],
    ["o voo que sai às 19h atrasou 1 hora", 60],
    ["era para sair às 19h e atrasou 1 hora", 60],
    ["meu voo de 19h atrasou 40 minutos", 40],
    ["meu voo das 7 da noite atrasou 5 horas", 300],
    ["novo horário 20h", 60],
    ["nova saída 20h30", 90],
    ["vai sair 2 horas mais tarde", 120],
    ["o voo vai sair 5 horas atrasado", 300],
    ["está com 5h de atraso", 300],
    ["atrasou 5h", 300],
    ["atrasou umas 5h", 300],
    ["atraso previsto de 4h30", 270],
    ["era pra sair 19h, vai sair 23h40", 280],
    ["de 19h para 23h30", 270],
    ["atrasou quatro horas e quarenta minutos", 280],
    ["atrasou 4 horas e 40", 280],
    ["atrasou quatro horas e quarenta e cinco minutos", 285],
    ["atrasou 1 hora, vai sair às 20h", 60],
    ["atrasou para meia-noite", 300],
    // Segunda conferência de 25/12.
    ["o atraso vai ser de 2 horas", 120],
    ["o atraso foi de 2 horas", 120],
    ["atraso estimado de 2 horas", 120],
    ["o atraso foi de 4h30", 270],
    ["atrasou mais que 4 horas", 241],
    ["atrasou mais do que 4 horas", 241],
    ["passou de 4 horas de atraso", 241],
    ["voo AD 4040 do dia 14/01 atrasou 2 horas", 120],
    // Dúvida: o app pergunta, em vez de prometer ou negar.
    ["atrasou 3:30", null],
    ["2h30", null],
    ["o atraso passou para 3 horas", null],
    ["atrasou coisa de 3 horas", null],
    ["menos de 5 horas de atraso", null],
    ["atrasou até 5 horas", null],
    ["atrasou de 3 a 5 horas", null],
    ["atrasou 3,5 horas", null],
    ["eram 5 horas, agora 2", null],
    ["vai sair daqui 2 horas", null],
    ["sai em 2 horas", null],
    ["avisaram há 5 horas que o voo atrasou", null],
    ["cheguei 5 horas antes e o voo atrasou", null],
    ["atrasou, chega às 23h30", null],
    ["caso atrase 5 horas", null],
    // Terceira conferência: outro dia, soma e duração do voo.
    ["o voo de hoje foi remarcado para dia 16 às 21h", null],
    ["o voo do dia 14 foi remarcado para o dia 15 às 20h", null],
    ["meu voo de quinta passou para sexta às 20h", null],
    ["meu voo de hoje sai amanhã, às 20h", null],
    ["meu voo de hoje ficou para amanhã, saída às 20h", null],
    ["remarcado para depois de amanhã às 20h", null],
    ["ficou para amanhã às 20h", 1500],
    ["já atrasou 3 horas e agora mais 3 horas", null],
    ["atrasou mais 3 horas", null],
    ["meu voo de 1 hora atrasou", null],
    ["minha viagem de 1 hora atrasou", null],
    ["meu voo de 50 minutos atrasou", null],
    ["atrasou 2 horas, vai sair às 2330", null],
    ["meu voo vai atrasar 5 horas", 300],
    ["meu voo está com um atraso de 5 horas", 300],
    ["atrasou 5hrs", 300],
    ["o voo 4040 atrasou 5 horas", 300],
    ["a Gol atrasou meu voo em 3 horas", 180],
    ["meu voo de quinta atrasou 2 horas", 120],
    // Quarta conferência: leitura do relógio.
    ["passou para as 6 da tarde", null],
    ["atrasou para meia-noite e meia", 330],
    ["vai sair à 1h", 360],
    ["ficou para a 1h", 360],
    ["o voo agora é 9h", null],
    ["novo voo 9h", null],
    ["já são 9 horas e meu voo está atrasado", null],
    ["já são 5 horas de atraso", 300],
    ["o atraso já passou das 2 horas", null],
    ["vai sair às 12 da noite", 300],
    ["vai sair às vinte e duas", 180],
    ["vai sair às vinte e duas e trinta", 210],
    ["só sai depois das 23h", null],
    ["meu voo para o Rio de 1 hora atrasou", null],
    ["agora está no horário", null],
    ["informaram às 20h que o voo está atrasado", null],
    ["atrasou 4h15min", 255],
    // Contas que não fecham, ou contadas a partir de agora: pergunta.
    ["sai daqui a 2 horas", null],
    ["atrasou 1 hora, vai sair às 23h", null],
    ["era às 18h e vai sair às 23h", null],
  ])("%s", (frase, minutos) => {
    expect(atrasoDito(frase, "2027-01-14T19:00")).toBe(minutos);
  });
});

describe("auditoria de 25/12: quem cancelou e se cancelou mesmo", () => {
  it.each([
    ["não fui eu que cancelei, foi a Azul, voo do dia 21", "companhia"],
    ["voo do dia 21 cancelado", "companhia"],
    ["não foi a Azul, fui eu que cancelei", "pessoa"],
    ["já tinha cancelado o voo do dia 21", "pessoa"],
    ["o voo foi cancelado por mim", "pessoa"],
    ["foi a companhia", null],
    ["minha esposa cancelou o voo", "pessoa"],
    ["a gente cancelou", "pessoa"],
    ["não foi a Gol que cancelou", "pessoa"],
    ["não acredito que cancelaram meu voo", "companhia"],
  ])("%s", (frase, quem) => {
    expect(cancelouQuem(frase)).toBe(quem);
  });
  it.each([
    "e se cancelarem meu voo?",
    "não cancelaram meu voo",
    "não sei se cancelaram meu voo",
    "meu voo não foi cancelado",
    "caso cancelem meu voo",
    "talvez cancelem meu voo",
    "podem cancelar meu voo?",
    "vão cancelar meu voo?",
    "quando cancelam o voo, o que eu recebo?",
    "será que cancelaram meu voo?",
    "meu voo foi cancelado?",
    "não vão cancelar meu voo",
    "nunca cancelaram meu voo",
    "meu voo não tinha sido cancelado",
    "o voo não está mais cancelado",
    "meu voo pode ser cancelado",
    "vai ser cancelado",
    "disseram que o voo seria cancelado",
    "quase cancelaram meu voo",
    "cancelaram meu voo mas já voltou ao normal",
    "cancelaram todos os voos menos o meu",
    "meu voo foi cancelado ou só atrasou",
    "ouvi dizer que cancelaram o voo",
    "meu voo de ontem foi cancelado",
    "não disseram que meu voo foi cancelado",
    "meu voo foi cancelado, agora está no horário",
    "o voo da minha irmã foi cancelado",
    "cancelaram a meu pedido",
    "o João cancelou minha passagem",
    "se o voo atrasar 5 horas",
    "meu voo não atrasou",
  ])("não aconteceu: %s", (frase) => {
    const acao = /atras/.test(frase) ? "voo_atrasou" : "cancelaram_voo";
    expect(decidir(frase, e(acao, "v1"), contexto()).tipo).toBe("pergunta");
  });
  it.each([
    "Cancelaram meu voo, o que eu faço?",
    "cancelaram meu voo e agora?",
    "meu voo foi cancelado",
    "A Azul cancelou meu voo de hoje",
    "a Azul acabou de cancelar meu voo",
    "Acabaram de cancelar meu voo!",
    "Voo cancelado",
    "não acredito que cancelaram meu voo",
    "não me avisaram que o voo foi cancelado",
    "não consigo embarcar porque cancelaram meu voo",
    "Socorro, cancelaram meu voo das 19h para o Rio",
  ])("aconteceu, sem perguntar: %s", (frase) => {
    expect(decidir(frase, e("cancelaram_voo", "v1"), contexto())).toMatchObject(
      ajudaDe("hoje", "cancelado"),
    );
  });
  it.each([
    "claro que não",
    "foi não",
    "foi só atraso",
    "já voltou",
    "isso não aconteceu",
    "não foi a companhia",
    "não sei",
    "talvez",
  ])("resposta curta que não confirma: %s", (frase) => {
    for (const antes of ["Meu voo foi cancelado?", "Meu voo de hoje foi cancelado"])
      expect(
        JSON.stringify(decidir(frase, e("cancelaram_voo", "v1"), contexto(), antes)),
      ).not.toContain("ajuda=1");
  });
  it("“não” também desfaz o atraso perguntado", () => {
    expect(
      decidir("Não", e("voo_atrasou", "v1"), contexto(), "Meu voo atrasou 5 horas?"),
    ).toMatchObject({ texto: "Certo: não mudei nada." });
  });
  it("a pessoa e a companhia na mesma frase: pergunta quem foi", () => {
    expect(
      decidir("Cancelei porque a Azul cancelou meu voo de hoje", e("cancelei", "v1"), contexto()),
    ).toMatchObject({ tipo: "pergunta" });
  });
  it.each<[string, string, number | null]>([
    ["sai amanhã às 8h", "2027-01-15T07:00", 60],
    ["meu voo foi remarcado para amanhã às 7h20", "2027-01-15T07:00", 20],
    ["meu voo que sai amanhã às 7h atrasou", "2027-01-15T07:00", null],
    ["passou das 9h para as 8h40 da manhã", "2027-01-21T09:00", null],
    ["meu voo passou para as 8 e 50 da noite", "2027-01-21T21:15", null],
    ["meu voo passou para 8h50", "2027-01-21T21:15", null],
    ["atrasou para meio-dia e meia", "2027-01-14T08:00", 270],
    ["atrasou para meia-noite e quinze", "2027-01-14T20:00", 255],
    ["meu voo passou para meia-noite e meia", "2027-01-21T23:45", 45],
  ])("“amanhã” conta de hoje, e voo mais cedo não é atraso: %s", (frase, saida, minutos) => {
    expect(atrasoDito(frase, saida, "2027-01-14")).toBe(minutos);
  });
  it("mostra a nova saída que entendeu", () => {
    const c = contexto([voo("cedo", "2027-01-15T07:00")]);
    const d = decidir("Meu voo mudou, sai amanhã às 8h", e("voo_atrasou", "v1"), c);
    expect(d).toMatchObject({ texto: expect.stringContaining("Entendi: saída 15/01, às 8h.") });
  });
  it("a cidade e o dia novo não trocam o voo cancelado", () => {
    const c = contexto([
      HOJE,
      voo("volta", "2027-01-17T20:00", { origin: "SDU", destination: "CGH" }),
    ]);
    for (const [frase, id] of [
      ["Cancelaram meu voo e remarcaram para domingo", "hoje"],
      ["Cancelaram meu voo do Rio para São Paulo", "volta"],
      ["Cancelaram meu voo para o Rio", "hoje"],
      ["O voo do Santos Dumont foi cancelado", "volta"],
    ])
      expect(decidir(frase, e("cancelaram_voo", "v1"), c)).toMatchObject(ajudaDe(id, "cancelado"));
  });
  it("“minha volta” sem rotina, e a hora de outro voo: pergunta", () => {
    const c = contexto([HOJE, voo("outro", "2027-01-17T20:00")]);
    expect(decidir("Cancelaram minha volta", e("cancelaram_voo"), c).tipo).toBe("pergunta");
    const so = contexto([HOJE]);
    expect(decidir("Meu voo das 20 horas atrasou", e("voo_atrasou", "v1"), so).tipo).toBe(
      "pergunta",
    );
  });
  it.each([
    ["cancelaram o voo que sai amanhã", "amanha"],
    ["meu voo que sai amanhã foi cancelado", "amanha"],
    ["agora cancelaram o voo de amanhã", "amanha"],
    ["cancelaram agora o voo de amanhã", "amanha"],
    ["agora cancelaram meu voo do dia 21", "depois"],
    ["meu voo que sai dia 21 foi cancelado", "depois"],
    ["mudaram meu voo do dia 21 e cancelaram", "depois"],
    ["cancelaram meu voo e agora é amanhã às 7h", "hoje"],
  ])("o dia dito escolhe o voo cancelado: %s", (frase, id) => {
    const c = contexto([HOJE, voo("amanha", "2027-01-15T07:00"), DEPOIS]);
    const d = JSON.stringify(decidir(frase, e("cancelaram_voo", "v1"), c));
    // Perguntar também serve; escolher outro voo, não.
    if (d.includes("ajuda=1")) expect(d).toContain(`voo=${id}&`);
    else expect(d).toContain('"tipo":"pergunta"');
    if (!frase.startsWith("mudaram")) expect(d).toContain("ajuda=1");
  });
  it("“às 7h” pode ser 19h: vale o voo que a IA aponta, ou pergunta", () => {
    const c = contexto([HOJE, voo("amanha", "2027-01-15T07:00")]);
    const frase = "cancelaram o voo que sai às 7h";
    expect(decidir(frase, e("cancelaram_voo", "v2"), c)).toMatchObject(
      ajudaDe("amanha", "cancelado"),
    );
    expect(decidir(frase, e("cancelaram_voo"), c).tipo).toBe("pergunta");
  });
  it("com dois voos, “que sai amanhã” escolhe o de amanhã", () => {
    const c = contexto([HOJE, voo("amanha", "2027-01-15T20:00")]);
    const d = decidir("Meu voo que sai amanhã atrasou 5 horas", e("voo_atrasou", "v2"), c);
    expect(JSON.stringify(d)).toContain("voo=amanha");
  });
  it("o dia novo não escolhe o voo", () => {
    const so = contexto([HOJE]);
    expect(decidir("só sai amanhã às 7h", e("voo_atrasou", "v1"), so)).toMatchObject(
      ajudaDe("hoje", "atrasado&minutos=720"),
    );
    const doisDias = contexto([HOJE, voo("amanha", "2027-01-15T20:00")]);
    expect(
      decidir("remarcaram para amanhã às 20h", e("voo_atrasou", "v2"), doisDias),
    ).toMatchObject(ajudaDe("hoje", "atrasado&minutos=1500"));
  });
  it("resposta curta à pergunta do app vale; “não” encerra", () => {
    const antes = "Meu voo foi cancelado?";
    expect(decidir("Sim", e("cancelaram_voo", "v1"), contexto(), antes)).toMatchObject(
      ajudaDe("hoje", "cancelado"),
    );
    expect(decidir("Não", e("cancelaram_voo", "v1"), contexto(), antes)).toMatchObject({
      tipo: "resposta",
      texto: "Certo: não mudei nada.",
    });
  });
  it("na véspera, até 4 horas é mudança de horário; mais que isso, as três saídas", () => {
    const cedo = voo("cedo", "2027-01-15T07:00");
    const c = contexto([cedo], "19:30");
    expect(decidir("Meu voo atrasou 1 hora", e("voo_atrasou", "v1"), c)).toMatchObject({
      link: { href: expect.stringContaining("caso=mudou") },
    });
    expect(decidir("Meu voo atrasou 5 horas", e("voo_atrasou", "v1"), c)).toMatchObject(
      ajudaDe("cedo", "atrasado&minutos=300"),
    );
  });
  it("dois voos hoje: a hora da saída, dita junto do atraso, escolhe o voo", () => {
    const c = contexto([voo("cedo", "2027-01-14T18:40"), HOJE]);
    expect(decidir("O voo das 19h atrasou 5 horas", e("voo_atrasou", "v2"), c)).toMatchObject(
      ajudaDe("hoje", "atrasado&minutos=300"),
    );
  });
});

describe("linha 17: ônibus", () => {
  it("fala com quem vendeu, sem as regras de avião", () => {
    const c = contexto([{ ...HOJE, airline: "BUS" }]);
    const texto = JSON.stringify(decidir("Cancelaram meu ônibus", e("cancelaram_voo", "v1"), c));
    expect(texto).toContain("Fale com quem vendeu");
    expect(texto).not.toContain("ajuda=1");
  });
});

describe("linha 18: foi a pessoa ou a companhia?", () => {
  it("“cancelei” continua como hoje", () => {
    expect(decidir("Cancelei o voo do dia 21", e("cancelei", "v2"), contexto())).toMatchObject({
      tipo: "confirmar-cancelamento",
      bookingId: "b-depois",
    });
  });
  it("a IA e a frase discordam: pergunta", () => {
    for (const [frase, acao] of [
      ["Meu voo do dia 21 foi cancelado", "cancelei"],
      ["Cancelaram o voo do dia 21", "cancelei"],
      ["A Azul cancelou meu voo do dia 21", "cancelei"],
      ["Cancelei o voo do dia 21", "cancelaram_voo"],
    ] as const)
      expect(decidir(frase, e(acao, "v2"), contexto())).toEqual({
        tipo: "pergunta",
        texto: "Foi você que cancelou ou foi a companhia?",
      });
  });
  it("a resposta “foi a companhia” guarda o dia dito antes", () => {
    const antes = antesQueVale(
      { frase: "Meu voo do dia 21 foi cancelado", acao: "cancelei" },
      "cancelaram_voo",
    );
    expect(decidir("Foi a companhia", e("cancelaram_voo", "v2"), contexto(), antes)).toMatchObject(
      ajudaDe("depois", "cancelado"),
    );
  });
});
