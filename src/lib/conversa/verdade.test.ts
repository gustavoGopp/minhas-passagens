import { describe, expect, it } from "vitest";
import { cenario, codigoDa, semanaDo } from "./avaliacao/cenario";
import { numerosDitos } from "./datas-da-frase";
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

it("lê número por extenso", () => {
  const lidos = (t: string) => [...numerosDitos(t)].sort((a, b) => a - b);
  expect(lidos("duzentos e sessenta")).toEqual([60, 200, 260]);
  expect(lidos("cento e vinte e cinco reais")).toEqual([5, 20, 100, 125]);
  expect(lidos("dia nove de janeiro às 7h30")).toEqual([7, 9, 30]);
});
