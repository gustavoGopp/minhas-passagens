import { describe, expect, it } from "vitest";
import type { DaRotina } from "./rotina";
import { diasEmPalavras, estadia, faixasDe, horarioEmPalavras, lerRotina } from "./tela";

const ida = [
  { weekday: 0, from: "12:00", to: "23:59" },
  { weekday: 1, from: "00:00", to: "08:00" },
];
const volta = [
  { weekday: 5, from: "00:00", to: "13:00" },
  { weekday: 4, from: "18:00", to: "23:59" },
];

describe("a rotina em palavras", () => {
  it("diz o horário como se fala", () => {
    const h = (from: string, to: string) => horarioEmPalavras({ from, to });
    expect(h("12:00", "23:59")).toBe("depois das 12h");
    expect(h("00:00", "08:00")).toBe("até 8h");
    expect(h("18:30", "21:00")).toBe("das 18h30 às 21h");
    expect(h("00:00", "23:59")).toBe("a qualquer hora");
    expect(h("01:00", "23:59")).toBe("depois da 1h");
  });
  it("junta os dias na ordem da viagem", () => {
    expect(diasEmPalavras(ida)).toBe("domingo depois das 12h ou segunda até 8h");
    expect(diasEmPalavras(volta)).toBe("quinta depois das 18h ou sexta até 13h");
    // Sábado e domingo: a viagem começa no sábado.
    expect(
      diasEmPalavras([
        { weekday: 0, from: "00:00", to: "23:59" },
        { weekday: 6, from: "00:00", to: "23:59" },
      ]),
    ).toBe("sábado a qualquer hora ou domingo a qualquer hora");
  });
});

describe("a semana desenhada", () => {
  it("emenda o fim de um dia no começo do outro", () => {
    expect(faixasDe(ida)).toEqual([{ inicio: 12 / 168, fim: 32 / 168 }]);
    expect(faixasDe(volta)).toEqual([{ inicio: 114 / 168, fim: 133 / 168 }]);
  });
  it("a estadia é entre a última hora da ida e a primeira da volta", () => {
    expect(estadia(faixasDe(ida), faixasDe(volta))).toEqual({ inicio: 32 / 168, fim: 114 / 168 });
    // Volta antes da ida na semana: não há um pedaço só para desenhar.
    expect(estadia(faixasDe(volta), faixasDe(ida))).toBeNull();
  });
});

describe("o que a pessoa escreveu", () => {
  const certo = {
    ida: { origin: "SDU", destination: "CGH", slots: ida },
    volta: { origin: "CGH", destination: "SDU", slots: volta },
    teto: "250",
    aceita: "260",
    airlines: ["G3"],
    allow_connections: false,
  };
  const ler = (mudou: object) => lerRotina({ ...certo, ...mudou }, "Rio de Janeiro");
  it("lê o teto e quanto acima dele ainda serve", () => {
    const lida = ler({}) as { rotina: DaRotina };
    expect(lida.rotina).toMatchObject({ teto_cents: 25000, margem_cents: 1000 });
  });
  it.each([
    ["sem teto", { teto: "" }, "Diga o teto por passagem."],
    ["teto que não é valor", { teto: "duzentos" }, /^Teto: /],
    ["aceita menos que o teto", { aceita: "200" }, "O “aceita até” não pode ser menor que o teto."],
    ["ida sem dia", { ida: { ...certo.ida, slots: [] } }, "Escolha pelo menos um dia para a ida."],
    [
      "volta sem dia",
      { volta: { ...certo.volta, slots: [] } },
      "Escolha pelo menos um dia para a volta.",
    ],
    [
      "horário ao contrário",
      { ida: { ...certo.ida, slots: [{ weekday: 1, from: "10:00", to: "08:00" }] } },
      "Na segunda da ida, o horário termina antes de começar.",
    ],
    [
      "ida que não sai de casa",
      { ida: { ...certo.ida, origin: "BSB" } },
      "A ida precisa sair de Rio de Janeiro, onde você mora.",
    ],
    [
      "volta que não chega em casa",
      { volta: { ...certo.volta, destination: "BSB" } },
      "A volta precisa chegar em Rio de Janeiro, onde você mora.",
    ],
    [
      "volta de outra cidade",
      { volta: { ...certo.volta, origin: "BSB" } },
      "A volta precisa sair da cidade aonde a ida chega.",
    ],
    ["aeroporto que não existe", { ida: { ...certo.ida, destination: "XX" } }, /aeroporto/],
    ["nada", { ida: null }, "Dados inválidos."],
  ])("recusa %s", (_, mudou, erro) => {
    const lida = ler(mudou) as { error: string };
    if (erro instanceof RegExp) expect(lida.error).toMatch(erro);
    else expect(lida.error).toBe(erro);
  });
  it("sem “aceita até”, vale só o teto", () => {
    expect((ler({ aceita: "" }) as { rotina: DaRotina }).rotina.margem_cents).toBe(0);
  });
});
