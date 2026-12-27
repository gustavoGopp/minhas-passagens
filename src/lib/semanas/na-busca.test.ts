import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { TrechoDaPessoa } from "@/lib/prices/calendario";
import { diasDeFeriado, diasSemCobranca } from "./na-busca";
import type { SemViagem } from "./sem-viagem";
import { rotinaDe, type MonitorDaRotina } from "./semanas";

// Exemplos 2, 3, 4 e 7 da tabela aprovada pelo dono em 26/12/2026 (docs/DECISOES.md).
const MONITORES: MonitorDaRotina[] = [
  { id: "ida", active: true, ...PONTE_AEREA.rioSp },
  { id: "volta", active: true, ...PONTE_AEREA.spRio },
];
const rotina = rotinaDe(MONITORES, "Rio de Janeiro")!;
const holidays = getHolidays(2027, {
  uf: "RJ",
  city: "RJ-RJ",
  tambem: lugaresDaRotina(MONITORES),
});
const trecho = (local: string, rota: string, airline = "G3"): TrechoDaPessoa => {
  const [origin, destination] = rota.split(">");
  return {
    airline,
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    status: "active",
  };
};
const cala = (p: {
  rota?: { origin: string; destination: string };
  trechos?: TrechoDaPessoa[];
  marcas?: { id: string; de: string; para: string; dia: string }[];
}) =>
  diasSemCobranca({
    rotina,
    rota: p.rota ?? PONTE_AEREA.rioSp,
    trechos: p.trechos ?? [],
    marcas: p.marcas ?? [],
  });

describe("o que a busca não cobra", () => {
  it("exemplo 2: comprou domingo 10/01, a busca de data escolhida cala a segunda 11/01", () => {
    const d = cala({ trechos: [trecho("2027-01-10T17:30", "SDU>CGH")] });
    expect(d.has("2027-01-11")).toBe(true);
    // A terça colada também é a mesma ida; a semana seguinte, não.
    expect(d.has("2027-01-12")).toBe(true);
    expect(d.has("2027-01-17")).toBe(false);
  });
  it("exemplo 3: ônibus comprado continua com preço de voo", () => {
    expect(cala({ trechos: [trecho("2027-01-17T23:00", "SDU>CGH", "BUS")] }).size).toBe(0);
  });
  it("exemplo 4: 'Não viajo' na ida de 14/03 cala qualquer busca do trecho", () => {
    const marcas = [{ id: "m", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-03-14" }];
    const d = cala({ marcas });
    expect(["2027-03-14", "2027-03-15"].every((x) => d.has(x))).toBe(true);
    expect(cala({ marcas, rota: PONTE_AEREA.spRio }).size).toBe(0);
  });
  it("viagem fora da rotina não é calada por uma compra da rotina", () => {
    const d = cala({
      rota: { origin: "SDU", destination: "SSA" },
      trechos: [trecho("2027-01-10T17:30", "SDU>CGH")],
    });
    expect(d.size).toBe(0);
  });
  it("exemplos 4 e 7: 'Não viajo' cala também o dia a mais do feriado", () => {
    const marcas = [{ id: "m", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-24" }];
    const d = cala({ marcas });
    expect(["2027-01-24", "2027-01-25", "2027-01-26"].every((x) => d.has(x))).toBe(true);
    expect(["2027-01-17", "2027-01-18", "2027-01-31"].some((x) => d.has(x))).toBe(false);
  });
});

describe("feriado colado dá mais dias para buscar", () => {
  const extras = (
    qual: "ida" | "volta",
    hoje: string,
    trechos: TrechoDaPessoa[] = [],
    marcas: SemViagem[] = [],
  ) =>
    diasDeFeriado({
      rotina,
      rota: PONTE_AEREA[qual === "ida" ? "rioSp" : "spRio"],
      trechos,
      marcas,
      holidays,
      today: hoje,
      semanas: 4,
    });

  it("exemplo 7: seg 25/01 é feriado em São Paulo: busca também a terça até 8h", () => {
    expect(extras("ida", "2027-01-10")).toEqual([
      { date: "2027-01-25", windows: [{ from: "00:00", to: "23:59" }] },
      { date: "2027-01-26", windows: [{ from: "00:00", to: "08:00" }] },
    ]);
  });
  it("qui 27/05 é feriado: a volta também na quarta depois das 18h", () => {
    expect(extras("volta", "2027-05-10")).toEqual([
      { date: "2027-05-26", windows: [{ from: "18:00", to: "23:59" }] },
    ]);
  });
  it("sem feriado perto, sem rotina ou em outra rota, nada a mais", () => {
    expect(extras("ida", "2027-06-20")).toEqual([]);
    const base = { trechos: [], marcas: [], holidays, today: "2027-01-10", semanas: 4 };
    expect(diasDeFeriado({ ...base, rotina: null, rota: PONTE_AEREA.rioSp })).toEqual([]);
    expect(diasDeFeriado({ ...base, rotina, rota: { origin: "SDU", destination: "SSA" } })).toEqual(
      [],
    );
  });
  it("com a ida já comprada, não busca o dia a mais dela", () => {
    expect(extras("ida", "2027-01-10", [trecho("2027-01-24T17:00", "SDU>CGH")])).toEqual([]);
  });
  it("com 'Não viajo' na semana, ou passagem que ele não vai usar porque não viaja, nada a mais", () => {
    const marcas = [{ id: "m", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-01-24" }];
    expect(extras("ida", "2027-01-10", [], marcas)).toEqual([]);
    const comprada = trecho("2027-01-24T17:00", "SDU>CGH");
    const [naoViaja, outroJeito] = (["nao_viajo", "outro_jeito"] as const).map((sem_uso) =>
      extras("ida", "2027-01-10", [{ ...comprada, sem_uso }]),
    );
    expect(naoViaja).toEqual([]);
    expect(outroJeito).toHaveLength(2);
  });
});
