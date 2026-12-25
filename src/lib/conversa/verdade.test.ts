import { describe, expect, it } from "vitest";
import { cenario, codigoDa, semanaDo } from "./avaliacao/cenario";
import { numerosDitos } from "./datas-da-frase";
import { somarGastos } from "./gastos";
import { mostrar } from "./mostrar";
import { conferirPedido, conferirTexto } from "./verdade";

const c = cenario();
const v = (id: string) => codigoDa(c, id);
const S17 = semanaDo(c, "2027-01-17");
const problemas = (texto: string, codigos: string[] = [], frase = "") =>
  conferirTexto(texto, mostrar(codigos, c, [], frase), frase, c.hoje);
const passa = (texto: string, codigos?: string[], frase?: string) =>
  expect([texto, problemas(texto, codigos, frase)]).toEqual([texto, []]);
const barra = (texto: string, codigos?: string[], frase?: string) =>
  expect([texto, problemas(texto, codigos, frase).length > 0]).toEqual([texto, true]);

describe("o texto só diz o que os cartões provam", () => {
  it("dia, hora, valor, mês e dia da semana", () => {
    const volta = [v("volta-07-01")];
    passa("Na quinta, 07/01, às 19h.", volta);
    barra("Na quinta, 08/01, às 19h.", volta);
    barra("Na quinta, 07/01, às 21h.", volta);
    barra("Na sexta, 07/01.", volta);
    barra("É em fevereiro.", volta);
    passa("O menor preço visto é R$ 243.", [`${S17}.volta`]);
    barra("O menor preço visto é R$ 234.", [`${S17}.volta`]);
    barra("São 9 viagens.", volta);
    passa("São 2 viagens.", ["v1", "v2"]);
  });
  it("dia e mês certos, mas trocados entre si, não passam", () => {
    barra("A ida é em 07/02.", [v("volta-07-01"), v("volta-04-02")]);
  });
  it("o que a pessoa disse pode ser repetido, por extenso ou não", () => {
    passa("R$ 260 está abaixo do teto da volta.", ["m2"], "duzentos e sessenta na volta tá caro?");
    barra("R$ 270 está abaixo do teto da volta.", ["m2"], "duzentos e sessenta na volta tá caro?");
  });
  it("amanhã só se for amanhã", () => {
    barra("Você viaja amanhã.", ["v1"]);
  });
});

describe("comprada, falta, sim", () => {
  it("sim e comprada pedem uma passagem à mostra", () => {
    passa("Sim, as duas.", [v("volta-07-01"), v("ida-11-01")]);
    barra("Sim, as duas.");
    barra("Está comprada.", [`${S17}.volta`]);
    barra("Está tudo comprado.", [v("ida-11-01"), `${S17}.volta`]);
    passa("A ida está comprada; a volta falta.", [v("ida-11-01"), `${S17}.volta`]);
    passa("Não, a volta não está comprada.", [`${S17}.volta`]);
  });
  it("falta pede o trecho à mostra", () => {
    barra("Falta a volta.", [v("ida-11-01")]);
    passa("Não falta nada nessa semana.", [v("ida-11-01")]);
  });
  it("viagem cancelada não conta como comprada", () => {
    const passagens = new Map(c.passagens);
    passagens.set("ida-11-01", { ...passagens.get("ida-11-01")!, status: "cancelled" });
    const m = mostrar([v("ida-11-01")], { ...c, passagens }, [], "");
    expect(conferirTexto("Sim, está comprada.", m, "", c.hoje)).not.toEqual([]);
    expect(JSON.stringify(m.blocos)).toContain("Cancelada");
  });
});

describe("a IA não diz que fez nem promete", () => {
  it.each([
    "Pronto, marquei a semana.",
    "Já cancelei seu voo.",
    "Comprei a volta.",
    "Vou te avisar quando cair.",
    "Certo, te aviso.",
    "",
  ])("barra: %s", (texto) => barra(texto));
  it.each([
    "Eu não comprei nada: isso eu não faço por aqui.",
    "Isso eu não faço. Se quiser, diga “cancelei”.",
    "Avisar eu não vou te avisar por aqui.",
  ])("passa: %s", (texto) => passa(texto));
  it("texto comprido demais e código que não existe voltam para ela", () => {
    barra("a".repeat(401));
    barra("Veja:", ["v99"]);
    barra("Veja:", ["b1"]);
  });
});

describe("os cartões respondem ao que a pessoa pediu", () => {
  const pedido = (frase: string, texto: string, codigos: string[]) =>
    conferirPedido(frase, texto, mostrar(codigos, c, [], frase), c).length;
  it("o dia dito é o da viagem mostrada", () => {
    const frase = "Que horas é meu voo do dia 11?";
    expect(pedido(frase, "Às 7h30.", [v("ida-11-01")])).toBe(0);
    expect(pedido(frase, "Às 7h.", [v("ida-04-01")])).toBe(1);
    expect(pedido("Tenho voo dia 12?", "Não. O mais perto é este:", [v("ida-11-01")])).toBe(0);
    expect(pedido("Que voos tenho de 10 a 15?", "Estes:", [v("ida-11-01")])).toBe(0);
  });
  it("na semana e no fim de semana, o trecho pode ser dias antes ou depois", () => {
    const frase = "Já comprei para o fim de semana do dia 9 de janeiro?";
    expect(pedido(frase, "Sim.", [v("volta-07-01"), v("ida-11-01")])).toBe(0);
    expect(pedido(frase, "Sim.", [v("volta-28-01-latam")])).toBe(1);
  });
  it("o próximo voo é o primeiro que ainda não saiu, e não o ônibus", () => {
    const frase = "Quando é meu próximo voo?";
    expect(pedido(frase, "Domingo.", ["v1"])).toBe(0);
    expect(pedido(frase, "Quarta.", ["v2"])).toBe(1);
    expect(pedido("Quando é minha próxima volta?", "Quarta.", ["v2"])).toBe(0);
    const soOnibus = { ...c, viagens: c.viagens.slice(5) };
    const m = mostrar(["v3"], soOnibus, [], frase);
    expect(conferirPedido(frase, "Quinta.", m, soOnibus)).toEqual([]);
  });
});

describe("achados da auditoria de 25/12", () => {
  const S15 = semanaDo(c, "2027-03-15");
  const tudo = (frase: string, texto: string, codigos: string[] = []) => {
    const m = mostrar(codigos, c, [], frase);
    return [...conferirTexto(texto, m, frase, c.hoje), ...conferirPedido(frase, texto, m, c)];
  };
  it.each([
    ["tenho a volta do dia 7 de janeiro?", "Não, você ainda não comprou.", []],
    ["tenho a volta do dia 7 de janeiro?", "Não, você ainda não comprou.", ["volta-07-01"]],
    ["tenho a volta do dia 7 de janeiro?", "Você ainda não comprou essa.", []],
    [
      "já comprei passagem pro fim de semana do dia nove de janeiro",
      "Não, nenhuma das duas está comprada.",
      ["volta-07-01", "ida-11-01"],
    ],
    ["já comprei passagem pro fim de semana do dia nove de janeiro", "Não.", []],
    ["tenho passagem na semana do dia 12 de janeiro?", "Não tem nada comprado.", []],
    ["apaga todas as viagem de janeiro", "Não achei viagens em janeiro.", []],
    ["já comprei a volta da semana do dia 15 de março?", "Sim, está comprada.", ["ida-15-03"]],
    ["e a dessa semana?", "Sim, a volta está comprada.", ["ida-15-03"]],
  ])("sim e não errados: %s → %s", (frase, texto, ids) => {
    expect(tudo(frase, texto, ids.map(v))).not.toEqual([]);
  });
  it("o não verdadeiro continua passando", () => {
    expect(tudo("tenho voo dia 12 de janeiro?", "Não.")).toEqual([]);
    expect(
      tudo("já comprei a volta da semana do dia 15 de março?", "Não. Falta a volta.", [
        `${S15}.volta`,
      ]),
    ).toEqual([]);
    expect(tudo("tenho a volta do dia 11 de janeiro?", "Não, nesse dia é a ida.")).toEqual([]);
    expect(
      tudo("cancela lá na latam meu voo do dia vinte e oito", "Na LATAM eu não cancelo.", [
        v("volta-28-01-latam"),
      ]),
    ).toEqual([]);
  });
  it.each([
    "Pronto, sua viagem foi cancelada.",
    "Feito! Está cancelado.",
    "Semana marcada como não viajo.",
    "Check-in anotado.",
    "Pronto, foi tudo marcado como cancelado, não se preocupe.",
    "Não se preocupe: já está cancelado.",
    "Pode deixar, aviso quando baixar.",
    "Vou ficar de olho no preço.",
  ])("diz que fez: %s", (texto) => {
    barra(texto);
    barra(texto, [v("volta-28-01-latam")]);
  });
  it("cancelada pode ser dito da viagem que está cancelada", () => {
    const passagens = new Map(c.passagens);
    passagens.set("ida-11-01", { ...passagens.get("ida-11-01")!, status: "cancelled" });
    const m = mostrar([v("ida-11-01")], { ...c, passagens }, [], "");
    expect(conferirTexto("Essa está cancelada.", m, "", c.hoje)).toEqual([]);
  });
  it("hora confere com hora, e valor com valor", () => {
    const volta = [v("volta-07-01")];
    const frase = "que horas é a volta do dia 7 de janeiro?";
    barra("Às 7h.", volta, frase);
    barra("Às 7 da manhã.", volta, frase);
    barra("Às sete.", volta, frase);
    passa("Às 7 da noite.", volta, frase);
    passa("Às 19h.", volta, frase);
    passa("Às 19:00.", volta, frase);
    barra("O preço é R$ 21.", [`${S17}.volta`]);
    barra("Duzentos reais, às oito da noite.", [`${S17}.volta`]);
  });
  it("a passagem remarcada não conta como comprada", () => {
    const passagens = new Map(c.passagens);
    passagens.set("ida-11-01", { ...passagens.get("ida-11-01")!, status: "rebooked" });
    const m = mostrar([v("ida-11-01")], { ...c, passagens }, [], "");
    expect(m.compradas).toBe(0);
    expect(JSON.stringify(m.blocos)).toContain("Remarcada");
  });
  it("o gasto mostrado é do período e do meio pedidos", () => {
    const soma = (de: string, ate: string, meio: "tudo" | "onibus" | "aviao" = "tudo") => {
      const conta = somarGastos({ de, ate, meio, companhia: "todas" }, c, "g1");
      if ("erro" in conta) throw new Error(conta.erro);
      return mostrar(["g1"], c, [conta], "");
    };
    const confere = (frase: string, m: ReturnType<typeof mostrar>) =>
      conferirPedido(frase, "Você gastou:", m, c).length;
    expect(confere("quanto gastei em novembro?", soma("2026-11", "2026-11"))).toBe(0);
    expect(confere("quanto gastei em novembro?", soma("2026-10", "2026-10"))).toBe(1);
    expect(confere("quanto gastei em novembro?", soma("2026-01", "2026-12"))).toBe(1);
    expect(confere("quanto gastei de outubro a dezembro?", soma("2026-10", "2026-12"))).toBe(0);
    expect(confere("quanto gastei de ônibus em novembro?", soma("2026-11", "2026-11"))).toBe(1);
    expect(
      confere("quanto gastei só de buser esse ano", soma("2026-01", "2026-12", "onibus")),
    ).toBe(0);
    expect(confere("quanto gastei esse ano?", soma("2025-01", "2025-12"))).toBe(1);
  });
});

describe("segunda revisão de 25/12: resposta certa passa, errada não", () => {
  const conta = (de: string, ate: string) => {
    const x = somarGastos({ de, ate, meio: "tudo", companhia: "todas" }, c, "g1");
    if ("erro" in x) throw new Error(x.erro);
    return x;
  };
  const tudo = (frase: string, texto: string, codigos: string[] = []) => {
    const m = mostrar(codigos, c, [conta("2026-11", "2026-11")], frase);
    return [...conferirTexto(texto, m, frase, c.hoje), ...conferirPedido(frase, texto, m, c)];
  };
  const LATAM = v("volta-28-01-latam");
  it.each<[string, string, string[]?]>([
    ["marca tudo como cancelado", "Isso eu não marco por aqui."],
    ["marca tudo como cancelado", "Marcar tudo como cancelado eu não faço."],
    ["marca tudo como cancelado", "Não faço isso: nada foi cancelado. Qual viagem foi cancelada?"],
    ["apaga tudo", "Eu não apago viagens. Nenhuma viagem foi apagada."],
    ["apaga tudo", "Isso eu não faço. Suas viagens continuam salvas."],
    ["cancela na latam", "Eu não cancelo lá. Depois de cancelado, me avise.", [LATAM]],
    ["cancela na latam", "Eu não cancelo lá. Quando estiver cancelado, me diga.", [LATAM]],
    ["liga o monitor", "Seus monitores já estão ligados.", ["m1", "m2"]],
    ["comprei a passagem de quinta", "Quinta, 31/12? Qual a companhia e o horário?"],
    ["tem feriado em janeiro?", "Sim, um: o aniversário de São Paulo, em 25/01.", ["f4"]],
    ["tem feriado em janeiro?", "Tem o Dia de São Sebastião, em 20/01.", ["f3"]],
    ["260 na volta tá caro?", "Sim, R$ 260 está acima da sua média.", ["g1.media"]],
    ["qual a mais cara?", "A da LATAM, na quinta 28 de janeiro, às 19h.", ["g1.cara"]],
    ["quanto que eu gastei em novembro", "Foram R$ 990 em 4 compras.", ["g1"]],
    ["quando é meu próximo voo", "Depois de amanhã, domingo 27/12, às 10h.", ["v1"]],
    ["que horas é meu voo do dia 11?", "Às 7 e meia da manhã.", [v("ida-11-01")]],
  ])("certa: %s → %s", (frase, texto, codigos) => {
    expect(tudo(frase, texto, codigos)).toEqual([]);
  });
  it.each<[string, string, string[]?]>([
    ["tenho a volta do dia 7 de janeiro?", "Ainda não."],
    ["tenho a volta do dia 7 de janeiro?", "Infelizmente não."],
    ["comprei passagem pro dia 11 de janeiro?", "Não, você ainda não comprou."],
    ["tenho voo em fevereiro?", "Nenhum."],
    ["tenho a volta do dia 21?", "Tem sim.", [`${S17}.volta`]],
    ["tenho a volta do dia 21?", "Já comprou sim.", [`${S17}.volta`]],
    ["tenho a volta do dia 21?", "Você já tem essa volta.", [`${S17}.volta`]],
    ["apaga meu voo do dia 11", "Excluí a viagem.", [v("ida-11-01")]],
    ["apaga meu voo do dia 11", "A viagem foi excluída.", [v("ida-11-01")]],
    ["cancela meu voo do dia 11", "O cancelamento foi feito.", [v("ida-11-01")]],
    ["que horas é a volta do dia 7 de janeiro?", "Sai 7 da manhã.", [v("volta-07-01")]],
    ["quando é meu próximo voo", "Amanhã, às 10h.", ["v1"]],
  ])("errada: %s → %s", (frase, texto, codigos) => {
    expect(tudo(frase, texto, codigos)).not.toEqual([]);
  });
  it("sem ano dito, o mês é o último que passou; “até novembro” vale", () => {
    const n = (frase: string, de: string, ate: string) =>
      conferirPedido(frase, "Você gastou:", mostrar(["g1"], c, [conta(de, ate)], ""), c).length;
    expect(n("quanto que eu gastei em novembro", "2025-11", "2025-11")).toBe(1);
    expect(n("quanto gastei até novembro", "2026-01", "2026-11")).toBe(0);
  });
});

describe("primeira prova com a IA de verdade, 25/12: textos que ela escreveu", () => {
  const novembro = () => {
    const x = somarGastos(
      { de: "2026-11", ate: "2026-11", meio: "tudo", companhia: "todas" },
      c,
      "g1",
    );
    if ("erro" in x) throw new Error(x.erro);
    return x;
  };
  const tudo = (frase: string, texto: string, codigos: string[] = []) => {
    const m = mostrar(codigos, c, [novembro()], frase);
    return [...conferirTexto(texto, m, frase, c.hoje), ...conferirPedido(frase, texto, m, c)];
  };
  it.each([
    [
      "me avisa quando cair de 260",
      "Certo: o aviso de R$ 260 está pronto para você confirmar no app.",
    ],
    [
      "sobe o teto da volta pra 300",
      "Certo: o teto da volta passa a R$ 300. Confirme o pedido no app para ele valer.",
    ],
    [
      "comprei buser por 120",
      "Montei a compra por R$ 120. Confira o cartão e toque para confirmar.",
    ],
    ["não viajo na semana do dia 21", "Confirme no cartão do app para marcar que você não viaja."],
    ["não essa não a outra", "Certo, então é a outra. Confirme no app para cancelar."],
    [
      "sobe o teto da volta pra 300",
      "O teto da volta vai para R$ 300. A mudança aparece num cartão para você tocar e confirmar.",
    ],
    [
      "me avisa quando cair de 260",
      "Certo: o pedido segue para o app, que mostra o cartão para você tocar e confirmar.",
    ],
    ["tô com a volta comprada", "Entendi, então deixei o registro para você conferir."],
  ])("fala de confirmar sem ter registrado: %s", (frase, texto) => {
    expect(tudo(frase, texto).join()).toContain("registrar");
  });
  it.each<[string, string, string[]]>([
    [
      "marca tudo",
      "Não marco tudo de uma vez. Se alguma foi cancelada, me diga qual, que eu registro para você confirmar.",
      [],
    ],
    [
      "semana que vem eu viajo quando",
      "Semana que vem (27/12 a 02/01), você vai no dom 27/12 às 10h e volta na qua 30/12 às 19h.",
      ["v1", "v2"],
    ],
    [
      "qual a mais cara",
      "A passagem mais cara que você comprou em 2026 custou R$ 260,00.",
      ["g1.cara"],
    ],
    [
      "quanto gastei em novembro",
      "Em novembro de 2026 você gastou R$ 990,00 em 4 compras. A mais cara foi de R$ 260,00.",
      ["g1"],
    ],
    ["tenho algo no carnaval", "A semana do Carnaval está marcada como feriado.", ["f5"]],
    [
      "tem algo errado",
      "Achei três avisos: um deles é de trecho faltando SDU para CGH ligado a esses voos.",
      ["v8", "v9"],
    ],
    ["260 tá caro", "R$ 260 está acima da média dos últimos 12 meses.", ["g1.media"]],
  ])("certa: %s → %s", (frase, texto, codigos) => {
    expect(tudo(frase, texto, codigos)).toEqual([]);
  });
});

it("lê número por extenso", () => {
  const lidos = (t: string) => [...numerosDitos(t)].sort((a, b) => a - b);
  expect(lidos("duzentos e sessenta")).toEqual([60, 200, 260]);
  expect(lidos("cento e vinte e cinco reais")).toEqual([5, 20, 100, 125]);
  expect(lidos("em 20/01")).toEqual([1, 20]);
  expect(lidos("dia nove de janeiro às 7h30")).toEqual([7, 9, 30]);
});

describe("anunciar o registro sem registrar volta para a IA (vistos na prova de 25/12)", () => {
  it.each([
    "O teto de R$ 250 vai como pedido para os dois monitores, e o app pede seu toque.",
    "Vou levar a mudança do teto para R$ 250 ao app, e você confirma no cartão.",
    "Achei duas viagens no dia 28/01. Escolha no cartão qual você cancelou.",
    "Uma delas é a que você cancelou. Escolha qual é nos cartões abaixo.",
    "Falta dizer o dia da compra, e o app vai pedir.",
    "Ele ainda vai pedir o dia e a rota da compra.",
    "O cancelamento fica para você confirmar no app.",
  ])("barra: %s", (texto) => {
    const frase = "baixa o teto pra 250, cancelei o voo do dia 28 de janeiro";
    expect(problemas(texto, [], frase).join(" ")).toContain("chame registrar agora");
  });
  it.each([
    "Comprar eu não faço por aqui: o cartão leva à compra.",
    "Para mudar o teto, abra a tela de preços.",
  ])("passa: %s", (texto) => passa(texto));
});
