import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { aconselhar, conselheiro, feriadoNoDia, linhasDoOnibus } from "./conselho";
import type { Perna, PrecoVisto, Semana } from "./semanas";

// "Compre, espere ou vá de ônibus": os 13 exemplos aprovados pelo dono em 27/12/2026. Cada
// "exemplo N" é uma linha da tabela (os 11 e 12 estão em tudo-certo e em pendencias).
// Hoje é domingo, 27/12/2026, e o teto é R$ 240.
const HOJE = "2026-12-27";
const FERIADOS = new Set(["2027-02-04", "2027-02-05", "2027-02-10"]);

const preco = (date: string, reais: number, time: string | null = "19:00"): PrecoVisto => ({
  monitorId: "m",
  date,
  time,
  cents: reais * 100,
  vistoEm: "2026-12-27T10:10:00Z",
});
const conselho = (
  datas: string | string[],
  reais: number | null,
  over: { hoje?: string; daParaEsperar?: boolean; semVoo?: true; vistoHoje?: boolean } = {},
) => {
  const dias = [datas].flat();
  const { semVoo, ...resto } = over;
  return aconselhar({
    datas: dias,
    preco: reais === null ? null : preco(dias[dias.length - 1], reais, semVoo ? null : undefined),
    tetoCents: 24000,
    hoje: HOJE,
    pertoDeFeriado: (d) => FERIADOS.has(d),
    ...resto,
  });
};

describe("o conselho de cada trecho que falta", () => {
  it("exemplo 1: cabe no teto, compre", () => {
    expect(conselho("2027-01-21", 235)).toEqual({
      tipo: "comprar",
      titulo: "Compre",
      detalhe: null,
    });
    expect(conselho("2027-01-21", 240).tipo).toBe("comprar");
  });

  it("exemplo 2: cabe no teto, mas o app já viu mais barato e há tempo: espere", () => {
    expect(conselho("2027-03-11", 238, { daParaEsperar: true })).toEqual({
      tipo: "esperar",
      titulo: "Espere",
      detalhe: "Cabe no teto, mas costuma aparecer por menos.",
    });
  });

  it("exemplo 3: acima do teto, espere até 14 dias antes", () => {
    expect(conselho("2027-03-11", 320)).toEqual({
      tipo: "esperar",
      titulo: "Espere até 25/02",
      detalhe: "Se baixar até o teto, eu aviso.",
    });
  });

  it("exemplo 4: faltam menos de 14 dias e o preço não chegou ao teto: ônibus", () => {
    expect(conselho("2027-01-08", 320)).toEqual({
      tipo: "onibus",
      garantir: false,
      titulo: "Vá de ônibus",
      detalhe: "Faltam 12 dias e o preço não chegou ao teto.",
    });
  });

  it("o limite: no 14º dia ainda espera, no 13º já é ônibus", () => {
    expect(conselho("2027-01-10", 320).titulo).toBe("Espere até hoje");
    expect(conselho("2027-01-09", 320).tipo).toBe("onibus");
  });

  it("com dois dias possíveis, a conta é a do primeiro", () => {
    expect(conselho(["2027-01-09", "2027-01-10"], 320).tipo).toBe("onibus");
    expect(conselho(["2027-03-11", "2027-03-12"], 320).titulo).toBe("Espere até 25/02");
  });

  it("exemplo 5: feriado e preço acima do dobro do teto: ônibus, e garanta logo", () => {
    expect(conselho(["2027-02-04", "2027-02-05"], 1422)).toEqual({
      tipo: "onibus",
      garantir: true,
      titulo: "Vá de ônibus, e garanta logo",
      detalhe: "É feriado e o preço passa do dobro do teto.",
    });
    // O dobro exato ainda espera; sem feriado, o preço alto também.
    expect(conselho("2027-02-05", 480).tipo).toBe("esperar");
    expect(conselho("2027-03-11", 1422).tipo).toBe("esperar");
  });

  it("exemplo 6: no feriado, espere só até 30 dias antes; depois, ônibus", () => {
    expect(conselho("2027-02-10", 300)).toEqual({
      tipo: "esperar",
      titulo: "Espere até 11/01",
      detalhe: "Depois disso, ônibus: no feriado ele pode lotar.",
    });
    expect(conselho("2027-02-10", 300, { hoje: "2027-01-11" }).titulo).toBe("Espere até hoje");
    expect(conselho("2027-02-10", 300, { hoje: "2027-01-12" })).toEqual({
      tipo: "onibus",
      garantir: true,
      titulo: "Vá de ônibus, e garanta logo",
      detalhe: "É feriado, faltam 29 dias e o preço não chegou ao teto.",
    });
    expect(conselho("2027-02-10", 240, { hoje: "2027-01-12" }).tipo).toBe("comprar");
  });

  it("exemplo 7: sem preço ainda, espere até 14 dias antes", () => {
    expect(conselho("2027-02-14", null)).toEqual({
      tipo: "esperar",
      titulo: "Espere até 31/01",
      detalhe: "Ainda não vi preço. Se aparecer um até o teto, eu aviso.",
    });
  });

  it("exemplo 8: faltam 10 dias e não há preço: ônibus", () => {
    expect(conselho("2027-01-06", null)).toEqual({
      tipo: "onibus",
      garantir: false,
      titulo: "Vá de ônibus",
      detalhe: "Faltam 10 dias e não vi preço nos seus horários.",
    });
    expect(conselho("2026-12-28", null).detalhe).toMatch(/^Falta 1 dia e/);
    expect(conselho(HOJE, null).detalhe).toMatch(/^É hoje e/);
  });

  // O exemplo 9 mandava comprar um preço não confirmado, "conferindo". Em 28/12/2026 o dono
  // trocou a regra: "Compre" só com voo que o Google mostrou hoje, dentro do teto.
  it("no teto, mas o preço é de ontem: espere", () => {
    expect(conselho("2027-01-21", 235, { vistoHoje: false })).toEqual({
      tipo: "esperar",
      titulo: "Espere",
      detalhe: "Cabia no teto, mas o preço não é de hoje. O app pergunta de novo de manhã.",
    });
  });

  it("no teto hoje, mas o app ainda não viu qual é o voo: diz que cabe, sem mandar comprar", () => {
    expect(conselho("2027-01-21", 235, { semVoo: true })).toEqual({
      tipo: "esperar",
      titulo: "Falta ver o voo",
      detalhe:
        "O preço é do Google, de hoje, nos seus horários. O app abre o voo numa das próximas manhãs, ou já, em “Ver o preço agora”.",
    });
    expect(conselho("2027-01-21", 260, { semVoo: true }).titulo).toBe("Espere até 07/01");
  });

  it("sem preço, basta um dos dias ser de feriado", () => {
    const { titulo } = conselho(["2027-02-10", "2027-02-11"], null);
    expect(titulo).toBe("Espere até 11/01");
  });
});

it("Carnaval de 2027: a véspera da folga é feriado (exemplo 5); o domingo seguinte, não (exemplo 7)", () => {
  const feriado = feriadoNoDia(getHolidays(2027, { uf: "RJ" }));
  const dias = ["2027-02-03", "2027-02-04", "2027-02-05", "2027-02-11", "2027-02-14"];
  expect(dias.filter(feriado)).toEqual(["2027-02-05", "2027-02-11"]);
});

describe("exemplo 13: a linha do ônibus que não pode esperar", () => {
  const falta = (datas: string[], reais: number | null): Perna => ({
    tipo: "falta",
    datas,
    preco: reais === null ? null : preco(datas[datas.length - 1], reais),
    monitorId: "m",
    trecho: { de: "São Paulo", para: "Rio de Janeiro", dia: datas[0] },
    soltar: [],
  });
  const semana = (volta: Perna): Semana => ({
    inicio: "2027-01-31",
    fim: "2027-02-06",
    ida: { tipo: "outro-meio" },
    volta,
    outras: [],
    feriados: [],
  });
  const conselhoDe = conselheiro({
    rotina: null,
    monitores: [{ id: "m", target_cents: 23000, margin_cents: 1000, margin_pct: null }],
    holidays: getHolidays(2027, { uf: "RJ" }),
    hoje: HOJE,
    timeZone: "America/Sao_Paulo",
  });
  const linhas = (volta: Perna) => linhasDoOnibus([semana(volta)], conselhoDe, () => false);

  it("diz o trecho e leva à tela dele", () => {
    expect(linhas(falta(["2027-02-04", "2027-02-05"], 1422))).toEqual([
      {
        texto: "Volta de 05/02: garanta o ônibus",
        href: "/app/trecho/volta-2027-02-04",
      },
    ]);
  });

  it("não aparece para quem ainda espera, nem fora de feriado, nem com o ônibus comprado", () => {
    expect(linhas(falta(["2027-02-05"], 300))).toEqual([]);
    expect(linhas(falta(["2027-01-08"], 320))).toEqual([]);
    // Exemplo 10: com o ônibus comprado, o trecho não falta mais.
    expect(linhas({ tipo: "outro-meio" })).toEqual([]);
  });

  it("monitor que não existe mais não aconselha; o histórico só pesa quando cabe no teto", () => {
    const p = falta(["2027-03-11"], 238) as Extract<Perna, { tipo: "falta" }>;
    expect(conselhoDe("volta", { ...p, monitorId: "x", preco: null })).toBeNull();
    const rota = { origin: "CGH", destination: "SDU", dias: [4], slots: [], monitores: [] };
    const comHistorico = conselheiro({
      rotina: { ida: null, volta: rota },
      monitores: [{ id: "m", target_cents: 24000, margin_cents: 0, margin_pct: null }],
      holidays: [],
      hoje: HOJE,
      timeZone: "America/Sao_Paulo",
      comparador: {
        opiniao: () => ({ nivel: "normal", frase: "", precos: 9, datas: 9, daParaEsperar: true }),
      },
    });
    expect(comHistorico("volta", p)?.titulo).toBe("Espere");
    expect(conselhoDe("volta", p)?.titulo).toBe("Compre");
    // 23h de sábado em São Paulo já é domingo em UTC: o preço é de ontem.
    const deOntem = { ...p, preco: p.preco && { ...p.preco, vistoEm: "2026-12-27T02:00:00Z" } };
    expect(conselhoDe("volta", deOntem)?.titulo).toBe("Espere");
  });
});
