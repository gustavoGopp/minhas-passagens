import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { MonitorRule } from "@/lib/prices/types";
import {
  planoDaRotina,
  rotinaNaTela,
  semanasOlhadas,
  type DaRotina,
  type MonitorSalvo,
} from "./rotina";

// Os exemplos aprovados pelo dono em 26/12/2026 no cartão "Posso construir o app novo com
// três abas?" (a tabela está em docs/DECISOES.md). Cada "exemplo N" é uma linha dela.
const CASA = "Rio de Janeiro";
const HOJE = "2026-12-26";

const monitor = (id: string, extra: Partial<MonitorSalvo>): MonitorSalvo => ({
  id,
  active: true,
  origin: "SDU",
  destination: "CGH",
  rule: PONTE_AEREA.rioSp.rule,
  horizon_weeks: 8,
  target_cents: 25000,
  margin_cents: 1000,
  margin_pct: null,
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
  name: null,
  ...extra,
});
const IDA = monitor("ida", {});
const VOLTA = monitor("volta", { ...PONTE_AEREA.spRio });
const datas = (
  id: string,
  ranges: Extract<MonitorRule, { kind: "dates" }>["ranges"],
  extra: Partial<MonitorSalvo> = {},
) => monitor(id, { rule: { kind: "dates", ranges }, ...extra });
const dom = (d: string) => ({ start: d, end: d, from: "12:00", to: "23:59" });
const seg = (d: string) => ({ start: d, end: d, from: "00:00", to: "08:00" });

const ROTINA: DaRotina = {
  ida: { origin: "SDU", destination: "CGH", slots: [...PONTE_AEREA.rioSp.rule.slots] },
  volta: { origin: "CGH", destination: "SDU", slots: [...PONTE_AEREA.spRio.rule.slots] },
  teto_cents: 25000,
  margem_cents: 1000,
  airlines: ["AD", "G3", "LA"],
  allow_connections: false,
};
const plano = (monitores: MonitorSalvo[], rotina = ROTINA) =>
  planoDaRotina({ rotina, monitores, homeCity: CASA, today: HOJE });

describe("rotina escrita uma vez", () => {
  it("exemplo 1: ida e volta passam a olhar 21 semanas", () => {
    const p = plano([IDA, VOLTA]);
    expect(p.ida.input.horizon_weeks).toBe(21);
    expect(p.volta.input.horizon_weeks).toBe(21);
  });

  it("exemplo 5: a volta de quinta vira quarta num lugar só, sem mexer na ida", () => {
    const slots = [{ weekday: 3, from: "18:00", to: "23:59" }];
    const p = plano([IDA, VOLTA], { ...ROTINA, volta: { ...ROTINA.volta, slots } });
    expect(p.volta).toMatchObject({ id: "volta", input: { rule: { kind: "weekly", slots } } });
    expect(p.ida.input.rule).toEqual(IDA.rule);
  });

  it("exemplo 6: o teto de R$ 230 vale para a ida e a volta", () => {
    const p = plano([IDA, VOLTA], { ...ROTINA, teto_cents: 23000 });
    expect([p.ida.input.target_cents, p.volta.input.target_cents]).toEqual([23000, 23000]);
  });

  it("exemplo 8: os dois semanais continuam os mesmos e o repetido é desligado, não apagado", () => {
    const repetido = datas("jan", [dom("2027-01-10"), seg("2027-01-11"), dom("2027-01-17")]);
    const p = plano([repetido, IDA, VOLTA]);
    expect([p.ida.id, p.volta.id]).toEqual(["ida", "volta"]);
    expect(p.desligar).toEqual(["jan"]);
    expect(p.encurtar).toEqual([]);
  });

  it("exemplo 9: segunda à tarde e terça cedo ficam; o resto do mesmo monitor sai", () => {
    const fora = [
      { start: "2027-01-04", end: "2027-01-04", from: "12:00", to: "23:59" },
      { start: "2027-01-05", end: "2027-01-05", from: "00:00", to: "08:00" },
    ];
    const p = plano([IDA, VOLTA, datas("misto", [...fora, dom("2027-01-10")])]);
    expect(p.desligar).toEqual([]);
    expect(p.encurtar).toEqual([{ id: "misto", rule: { kind: "dates", ranges: fora } }]);
  });

  it("um intervalo de dias é cortado só nos dias da rotina", () => {
    // sáb 09/01 a seg 11/01, até 8h: só a segunda é da rotina.
    const p = plano([
      IDA,
      VOLTA,
      datas("m", [{ start: "2027-01-09", end: "2027-01-11", from: "00:00", to: "08:00" }]),
    ]);
    expect(p.encurtar).toEqual([
      {
        id: "m",
        rule: {
          kind: "dates",
          ranges: [{ start: "2027-01-09", end: "2027-01-10", from: "00:00", to: "08:00" }],
        },
      },
    ]);
  });

  it("não mexe no monitor de outra rota, no pausado, no de teto maior nem no de aeroporto diferente", () => {
    const p = plano([
      IDA,
      VOLTA,
      datas("salvador", [dom("2027-01-10")], { destination: "SSA" }),
      datas("pausado", [dom("2027-01-10")], { active: false }),
      datas("caro", [dom("2027-01-10")], { target_cents: 60000 }),
      datas("galeao", [dom("2027-01-10")], { origin: "GIG" }),
      datas("conexao", [dom("2027-01-10")], { allow_connections: true }),
      datas("longe", [dom("2027-06-06")]),
    ]);
    expect(p.desligar).toEqual([]);
    expect(p.encurtar).toEqual([]);
  });

  it("baixar o teto não faz o repetido de antes parecer uma busca à parte", () => {
    const p = plano([IDA, VOLTA, datas("jan", [dom("2027-01-10")])], {
      ...ROTINA,
      teto_cents: 23000,
    });
    expect(p.desligar).toEqual(["jan"]);
  });

  it("um segundo monitor semanal do mesmo trecho também é repetido", () => {
    expect(plano([IDA, VOLTA, monitor("ida2", {})]).desligar).toEqual(["ida2"]);
  });

  it("um monitor semanal de outro aeroporto, com teto maior ou conexão continua ligado", () => {
    const p = plano([
      IDA,
      VOLTA,
      monitor("galeao", { origin: "GIG", destination: "GRU", target_cents: 40000 }),
      monitor("caro", { target_cents: 60000 }),
      monitor("conexao", { allow_connections: true }),
    ]);
    expect(p.desligar).toEqual([]);
  });

  it("intervalo longo que viraria mais de 20 pedaços fica como está, para dar para salvar", () => {
    const ano = { start: "2026-12-27", end: "2027-12-31", from: "12:00", to: "23:59" };
    const p = plano([IDA, VOLTA, datas("ano", [ano])]);
    expect([p.encurtar, p.desligar]).toEqual([[], []]);
  });

  it("com a busca da rotina pausada, salvar religa a mesma, com o histórico dela", () => {
    const pausada = monitor("ida", { active: false });
    const p = plano([pausada, monitor("velha", { origin: "GIG", active: false }), VOLTA]);
    expect(p.ida).toMatchObject({ id: "ida", input: { active: true } });
    // Com uma ligada, a pausada fica pausada.
    expect(plano([pausada, monitor("ida2", {}), VOLTA]).ida.id).toBe("ida2");
  });

  it("sem monitor nenhum, a rotina cria os dois", () => {
    const p = plano([]);
    expect([p.ida.id, p.volta.id]).toEqual([undefined, undefined]);
    expect(p.volta.input).toMatchObject({ origin: "CGH", active: true, kind: "weekly" });
  });

  it("aceita uma rotina que só muda os horários e mantém fonte, frequência e duração", () => {
    const p = plano([monitor("ida", { frequency: "twice_daily", max_duration_min: 90 }), VOLTA]);
    expect(p.ida.input).toMatchObject({ frequency: "twice_daily", max_duration_min: 90 });
  });
});

describe("a rotina que já existe, na tela", () => {
  it("lê dias, horários e teto dos monitores semanais", () => {
    expect(rotinaNaTela([IDA, VOLTA], CASA)).toEqual({ rotina: ROTINA, tetosDiferentes: false });
  });
  it("um semanal repetido não repete os dias; o de outro aeroporto não entra na rotina", () => {
    const sexta = [{ weekday: 5, from: "00:00", to: "13:00" }];
    const outro = monitor("galeao", { origin: "GIG", rule: { kind: "weekly", slots: sexta } });
    const r = rotinaNaTela([IDA, VOLTA, monitor("ida2", {}), outro], CASA);
    expect(r?.rotina.ida.slots).toEqual(ROTINA.ida.slots);
    const terca = [{ weekday: 2, from: "00:00", to: "08:00" }];
    const mais = monitor("terca", { rule: { kind: "weekly", slots: terca } });
    expect(rotinaNaTela([IDA, VOLTA, mais], CASA)?.rotina.ida.slots).toEqual([
      ...ROTINA.ida.slots,
      ...terca,
    ]);
  });
  it("diz quantas semanas dá para olhar: 21 com até dois dias por sentido, menos com mais", () => {
    expect(semanasOlhadas(ROTINA)).toBe(21);
    const dias = (n: number) =>
      Array.from({ length: n }, (_, weekday) => ({ weekday, from: "00:00", to: "23:59" }));
    const com = (n: number) => ({ ...ROTINA, volta: { ...ROTINA.volta, slots: dias(n) } });
    expect([3, 5].map((n) => semanasOlhadas(com(n)))).toEqual([20, 12]);
  });
  it("com tetos diferentes, mostra o maior e avisa", () => {
    const r = rotinaNaTela([monitor("ida", { target_cents: 20000 }), VOLTA], CASA);
    expect(r).toMatchObject({ rotina: { teto_cents: 25000 }, tetosDiferentes: true });
  });
  it("margem em porcentagem vira reais; sem monitor semanal ou sem cidade de casa, null", () => {
    const pct = { margin_cents: null, margin_pct: 10 };
    expect(
      rotinaNaTela([monitor("ida", pct), monitor("volta", { ...PONTE_AEREA.spRio, ...pct })], CASA)
        ?.rotina.margem_cents,
    ).toBe(2500);
    expect(rotinaNaTela([], CASA)).toBeNull();
    expect(rotinaNaTela([IDA, VOLTA], null)).toBeNull();
  });
  it("só com a ida, a volta vem com a rota ao contrário e sem dias", () => {
    expect(rotinaNaTela([IDA], CASA)?.rotina.volta).toEqual({
      origin: "CGH",
      destination: "SDU",
      slots: [],
    });
  });
});
