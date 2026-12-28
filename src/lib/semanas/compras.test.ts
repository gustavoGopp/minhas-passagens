import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { getHolidays } from "@/lib/holidays";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import {
  comprasDaSemana,
  diaDaLinhaNoInicio,
  linhaDoInicio,
  linhasDoResumo,
  type MonitorComTeto,
} from "./compras";
import { rotinaDe, type PrecoVisto } from "./semanas";

// "Compras da semana": os 15 exemplos aprovados pelo dono em 25/12/2026, em
// https://claude.ai/artifact/SAzhE7us6ZTnzuAVHD7AuA. Cada "exemplo N" é uma linha de lá.
const SP = "America/Sao_Paulo";
/** Domingo, 10/01/2027, 9h em Brasília. */
const DOMINGO = "2027-01-10T12:00:00Z";
const HOJE_CEDO = "2027-01-10T10:05:00Z";
const ONTEM = "2027-01-09T10:05:00Z";

const monitor = (id: string, over: Partial<MonitorComTeto> = {}): MonitorComTeto => ({
  id,
  active: true,
  ...(id.startsWith("ida") ? PONTE_AEREA.rioSp : PONTE_AEREA.spRio),
  target_cents: 25000,
  margin_cents: 1000,
  margin_pct: null,
  frequency: "daily",
  last_checked_at: HOJE_CEDO,
  last_error: null,
  ...over,
});
const MONITORES = [monitor("ida"), monitor("volta")];

const preco = (
  monitorId: string,
  quando: string,
  reais: number,
  over: Partial<PrecoVisto> = {},
): PrecoVisto => ({
  monitorId,
  date: quando.slice(0, 10),
  time: quando.slice(11),
  cents: reais * 100,
  vistoEm: HOJE_CEDO,
  airline: "G3",
  comprar: `/app/comprar?dia=${quando.slice(0, 10)}`,
  ...over,
});

let n = 0;
function voo(local: string, rota: string, over: Partial<FlightRow> = {}): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id: `f${++n}`,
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

type Entrada = Parameters<typeof comprasDaSemana>[0];
const compras = (precos: PrecoVisto[], over: Partial<Entrada> = {}) => {
  const monitores = over.monitores ?? MONITORES;
  return comprasDaSemana({
    rotina: rotinaDe(monitores, "Rio de Janeiro")!,
    monitores,
    bookings: [{ id: "ativa", status: "active" } as BookingRow],
    flights: [],
    precos,
    holidays: [],
    now: DOMINGO,
    timeZone: SP,
    ...over,
  });
};
const datas = (c: ReturnType<typeof compras>) => c.sugestoes.map((s) => s.preco.date);
const resumo = (c: ReturnType<typeof compras>) =>
  linhasDoResumo(c, DOMINGO, SP).map((l) => l.replaceAll("\u00a0", " "));

describe("o que ele sugere", () => {
  it("exemplo 1: volta de 18/03 por R$ 241 está no teto (alvo de R$ 250 mais R$ 10)", () => {
    const c = compras([preco("volta", "2027-03-18T19:05", 241)]);
    expect(c.tipo).toBe("compras");
    expect(c.sugestoes).toMatchObject([
      { qual: "volta", preco: { date: "2027-03-18", cents: 24100 }, tetoCents: 26000 },
    ]);
    expect(c.sugestoes[0].preco.comprar).toBe("/app/comprar?dia=2027-03-18");
    // Mudou o teto no monitor, muda aqui.
    const baixo = [monitor("ida"), monitor("volta", { target_cents: 23000 })];
    expect(compras([preco("volta", "2027-03-18T19:05", 241)], { monitores: baixo }).tipo).toBe(
      "nada",
    );
  });

  it("exemplo 2: R$ 260 entra e R$ 261 não, nem com a data perto", () => {
    expect(datas(compras([preco("volta", "2027-03-18T19:05", 260)]))).toEqual(["2027-03-18"]);
    expect(datas(compras([preco("volta", "2027-03-18T19:05", 261)]))).toEqual([]);
    expect(datas(compras([preco("volta", "2027-01-14T19:05", 261)]))).toEqual([]);
  });

  it("exemplo 3: de cinco, três: as próximas 4 semanas pela data, depois as mais baratas", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 230),
      preco("ida", "2027-04-05T07:00", 210),
      preco("volta", "2027-04-15T19:05", 220),
      preco("volta", "2027-02-04T19:10", 259),
      preco("ida", "2027-01-18T07:00", 255),
    ]);
    expect(datas(c)).toEqual(["2027-01-18", "2027-02-04", "2027-04-05"]);
    expect(c.aMais).toBe(2);
    expect(resumo(c)).toContain("Mais 2 dentro do teto.");
  });

  it("exemplo 4: comprado (mesmo de ônibus), 'Não viajo' e semana de feriado ficam de fora", () => {
    const precos = [
      preco("volta", "2027-03-18T19:05", 200),
      preco("ida", "2027-03-15T07:00", 200),
      preco("ida", "2027-02-08T07:00", 200),
    ];
    const c = compras(precos, {
      flights: [voo("2027-03-19T22:00", "CGH>SDU", { airline: "BUS" })],
      marcas: [{ id: "m", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-03-14" }],
      holidays: getHolidays(2027, {
        uf: "RJ",
        city: "RJ-RJ",
        tambem: [{ uf: "SP", city: "SP-SP" }],
      }),
    });
    expect(c.sugestoes).toEqual([]);
    expect(compras(precos).sugestoes).toHaveLength(3);
  });

  it("exemplo 5: de amanhã até 5 meses à frente", () => {
    const c = compras([
      preco("ida", "2027-01-10T20:00", 200),
      preco("ida", "2027-06-07T07:00", 200),
      preco("volta", "2027-06-10T19:05", 200),
    ]);
    // 150 dias depois de 10/01 é 09/06.
    expect(datas(c)).toEqual(["2027-06-07"]);
    expect(datas(compras([preco("ida", "2027-01-11T07:00", 200)]))).toEqual(["2027-01-11"]);
  });

  it("dois monitores no mesmo trecho: cada preço vale pelo teto do seu", () => {
    const monitores = [...MONITORES, monitor("volta-2", { target_cents: 20000 })];
    const c = compras(
      [preco("volta-2", "2027-03-18T19:05", 230), preco("volta", "2027-03-19T10:00", 255)],
      { monitores },
    );
    expect(datas(c)).toEqual(["2027-03-19"]);
    expect(c.tetoCents).toBeNull();
  });
});

describe("quinta ou sexta", () => {
  const outro = (c: ReturnType<typeof compras>) =>
    c.sugestoes[0].outroDia?.replaceAll("\u00a0", " ") ?? null;

  it("exemplo 6: até R$ 30 a mais, fica a quinta, e a linha fala da sexta", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 241),
      preco("volta", "2027-03-19T10:00", 223),
    ]);
    expect(datas(c)).toEqual(["2027-03-18"]);
    expect(outro(c)).toBe("Na sexta às 10:00 custa R$ 18 a menos e dá 15 horas a menos em casa.");
  });

  it("exemplo 7: acima de R$ 30, fica a sexta, e a linha fala da quinta", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 255),
      preco("volta", "2027-03-19T10:00", 198),
    ]);
    expect(datas(c)).toEqual(["2027-03-19"]);
    expect(outro(c)).toBe("Na quinta às 19:05 custa R$ 57 a mais e dá 15 horas a mais em casa.");
  });

  it("exemplo 8: a quinta acima do teto não é citada; na ida, domingo e segunda", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 290),
      preco("volta", "2027-03-19T10:00", 240),
    ]);
    expect(datas(c)).toEqual(["2027-03-19"]);
    expect(outro(c)).toBeNull();
    const ida = compras([
      preco("ida", "2027-04-04T18:00", 220),
      preco("ida", "2027-04-05T07:00", 245),
    ]);
    expect(datas(ida)).toEqual(["2027-04-05"]);
    expect(outro(ida)).toBe(
      "No domingo às 18:00 custa R$ 25 a menos e dá 13 horas a menos em casa.",
    );
  });

  it("outro dia mais caro e com menos tempo em casa não vira linha", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 223),
      preco("volta", "2027-03-19T10:00", 241),
    ]);
    expect(datas(c)).toEqual(["2027-03-18"]);
    expect(outro(c)).toBeNull();
  });
});

describe("quando não há nada bom", () => {
  it("exemplo 9: diz que hoje não há nada e mostra só o mais perto do teto", () => {
    const c = compras([
      preco("ida", "2027-04-04T18:20", 268),
      preco("volta", "2027-03-18T19:05", 290),
    ]);
    expect(c).toMatchObject({
      tipo: "nada",
      sugestoes: [],
      maisPerto: { qual: "ida", preco: { date: "2027-04-04" }, acimaCents: 800 },
    });
    expect(resumo(c).slice(0, 3)).toEqual([
      "Compras da semana",
      "Hoje, nada para comprar.",
      "O mais perto do teto: ida dom 04/04 às 18:20, R$ 268, R$ 8 acima.",
    ]);
  });

  it("exemplo 10: o trecho perto e caro aparece em 'Ainda faltam', com ou sem preço", () => {
    const c = compras([
      preco("ida", "2027-01-18T07:00", 390),
      preco("ida", "2027-04-05T07:00", 248),
    ]);
    expect(datas(c)).toEqual(["2027-04-05"]);
    const linhas = resumo(c);
    const faltam = linhas.slice(linhas.indexOf("Ainda faltam") + 1);
    // 4 semanas: ida e volta de cada uma.
    expect(faltam).toHaveLength(8);
    expect(faltam).toContain("Ida de 17 ou 18/01: R$ 390, seg 18/01 às 07:00.");
    expect(faltam).toContain("Volta de 21 ou 22/01: sem preço ainda.");
  });

  it("o que já está nas sugestões, ou é o mais perto do teto, não se repete embaixo", () => {
    const c = compras([preco("ida", "2027-01-18T07:00", 250)]);
    expect(c.faltam.map((f) => f.datas[0])).not.toContain("2027-01-17");
    const d = compras([preco("ida", "2027-01-18T07:00", 270)]);
    expect(d.maisPerto?.preco.date).toBe("2027-01-18");
    expect(d.faltam.map((f) => f.datas[0])).not.toContain("2027-01-17");
  });

  it("exemplo 11: a busca falhou ou está velha: não diz 'nada'", () => {
    const caro = [preco("volta", "2027-03-18T19:05", 290, { vistoEm: ONTEM })];
    for (const over of [
      { last_error: "Todas as consultas falharam." },
      { last_checked_at: ONTEM },
      { last_checked_at: null },
    ]) {
      const c = compras(caro, { monitores: [monitor("ida", over), monitor("volta", over)] });
      expect(c.tipo).toBe("nao-vi");
      expect(c.maisPerto).toBeNull();
      expect(resumo(c)[1]).toBe("Hoje não consegui ver os preços.");
      expect(resumo(c).join()).not.toContain("nada");
    }
    // Só um dos lados falhou, e o outro não tem nada: ainda não dá para dizer "nada".
    const meio = [monitor("ida"), monitor("volta", { last_error: "falhou" })];
    expect(resumo(compras([], { monitores: meio }))[1]).toBe(
      "Hoje não consegui ver os preços da volta.",
    );
    // Com sugestão, a falha do outro lado também é dita.
    const c = compras([preco("ida", "2027-04-05T07:00", 248)], { monitores: meio });
    expect(c.tipo).toBe("compras");
    expect(resumo(c)).toContain("Hoje não consegui ver os preços da volta.");
  });

  it("exemplo 11: com dois monitores no sentido, basta um falhar para não dizer 'nada'", () => {
    const monitores = [...MONITORES, monitor("volta-2", { last_error: "falhou" })];
    expect(resumo(compras([], { monitores }))[1]).toBe("Hoje não consegui ver os preços da volta.");
  });

  it("exemplo 11: monitor que só checa às segundas não vira falha no domingo se outro viu hoje", () => {
    const semanal = { frequency: "weekly", last_checked_at: "2027-01-04T10:05:00Z" } as const;
    const comUm = (over: Partial<MonitorComTeto>) =>
      compras([], { monitores: [...MONITORES, monitor("volta-2", over)] }).tipo;
    expect(comUm(semanal)).toBe("nada");
    expect(comUm({ ...semanal, last_error: "falhou" })).toBe("nao-vi");
    expect(comUm({ last_checked_at: semanal.last_checked_at })).toBe("nao-vi");
    // Sozinho, ele não viu os preços de hoje.
    expect(compras([], { monitores: [monitor("ida"), monitor("volta", semanal)] }).tipo).toBe(
      "nao-vi",
    );
  });

  it("exemplo 11: preço visto há mais de 3 dias não vale", () => {
    const velho = { vistoEm: "2027-01-07T11:59:00Z" };
    expect(datas(compras([preco("volta", "2027-03-18T19:05", 241, velho)]))).toEqual([]);
  });

  it("a busca deu certo e não achou nenhum preço nos horários: é 'nada', sem inventar", () => {
    const c = compras([]);
    expect(c).toMatchObject({ tipo: "nada", maisPerto: null });
    expect(resumo(c)[1]).toBe("Hoje, nada para comprar.");
  });

  it("exemplo 12: preço de ontem diz que é de ontem", () => {
    const c = compras([preco("volta", "2027-03-18T19:05", 241, { vistoEm: ONTEM })]);
    expect(resumo(c)[1]).toBe("Volta: R$ 241, qui 18/03 às 19:05, visto ontem, Gol.");
  });
});

describe("onde e quando aparece", () => {
  it("exemplo 14: a linha do Início só no domingo e na segunda, no fuso da pessoa", () => {
    expect(diaDaLinhaNoInicio(DOMINGO, SP)).toBe(true);
    expect(diaDaLinhaNoInicio("2027-01-12T02:59:00Z", SP)).toBe(true); // segunda, 23h59
    expect(diaDaLinhaNoInicio("2027-01-12T03:00:00Z", SP)).toBe(false);
    expect(diaDaLinhaNoInicio("2027-01-10T02:59:00Z", SP)).toBe(false); // sábado, 23h59
    const com = compras([
      preco("volta", "2027-03-18T19:05", 241),
      preco("ida", "2027-04-05T07:00", 248),
    ]);
    expect(linhaDoInicio(com)).toBe("Compras da semana: 2 dentro do teto");
    expect(linhaDoInicio(compras([]))).toBe("Compras da semana: hoje, nada");
  });

  it("exemplo 15: comprou, a sugestão some", () => {
    const precos = [preco("volta", "2027-03-18T19:05", 241)];
    expect(compras(precos).sugestoes).toHaveLength(1);
    const c = compras(precos, { flights: [voo("2027-03-18T19:05", "CGH>SDU")] });
    expect(c.sugestoes).toEqual([]);
  });

  it("tudo comprado: não há o que dizer no resumo nem no Início", () => {
    const rotina = rotinaDe([MONITORES[1]], "Rio de Janeiro")!;
    const flights = Array.from({ length: 23 }, (_, i) => {
      const d = new Date(Date.UTC(2027, 0, 14 + 7 * i)).toISOString().slice(0, 10);
      return voo(`${d}T19:05`, "CGH>SDU");
    });
    const c = compras([], { rotina, flights });
    expect(c.tipo).toBe("completo");
    expect(resumo(c)).toEqual([]);
    expect(linhaDoInicio(c)).toBeNull();
  });
});

describe("preço do calendário, ainda sem o voo (dono, 28/12/2026)", () => {
  it("entra no que cabe no teto, com o dia e sem a hora, e não compara horas em casa", () => {
    const c = compras([
      preco("volta", "2027-03-18T19:05", 241, { time: null, airline: undefined }),
      preco("volta", "2027-03-19T10:00", 223),
    ]);
    expect(c.sugestoes).toHaveLength(1);
    expect(c.sugestoes[0]).toMatchObject({ preco: { date: "2027-03-18" }, outroDia: null });
    expect(resumo(c)[1]).toBe("Volta: R$ 241, qui 18/03, falta ver o voo.");
  });
});
