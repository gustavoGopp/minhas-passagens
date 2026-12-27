import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { resumoDeDomingo } from "./resumo";
import { datasSemViagem } from "./sem-aviso";
import { leitorDasMarcas, type SemViagem } from "./sem-viagem";
import { proximasSemanas, rotinaDe, type MonitorDaRotina } from "./semanas";

// Tabela da sétima entrega ("Não viajo"). Cada "linha N" é uma linha dela:
// https://claude.ai/artifact/SUZr3gpSpWfMPLnSskYJy9
// Perfil com São Paulo: a ida é CGH → SDU (qui ou sex) e a volta é SDU → CGH (dom ou seg).
// Hoje é quarta, 06/01/2027, ao meio-dia.
const AGORA = "2027-01-06T15:00:00Z";
const SP = "São Paulo";
const RIO = "Rio de Janeiro";
const MONITORES: MonitorDaRotina[] = [
  { id: "para-sp", active: true, ...PONTE_AEREA.rioSp },
  { id: "para-rio", active: true, ...PONTE_AEREA.spRio },
];

let n = 0;
function voo(local: string, rota: string): FlightRow {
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
  };
}
const paraRio = (dia: string): SemViagem => ({ id: `rio-${dia}`, de: SP, para: RIO, dia });
const paraSp = (dia: string): SemViagem => ({ id: `sp-${dia}`, de: RIO, para: SP, dia });
/** Os dois trechos da semana de 14 a 20/01. */
const SEMANA = [paraRio("2027-01-14"), paraSp("2027-01-17")];

interface Caso {
  marcas?: SemViagem[];
  flights?: FlightRow[];
  casa?: string;
  now?: string;
  monitores?: MonitorDaRotina[];
}
const entrada = (c: Caso) => ({
  rotina: rotinaDe(c.monitores ?? MONITORES, c.casa ?? SP)!,
  bookings: [{ id: "ativa", status: "active" } as BookingRow],
  flights: c.flights ?? [],
  precos: [],
  holidays: getHolidays(2027, { uf: "SP", city: "SP-SP" }),
  marcas: c.marcas ?? [],
  now: c.now ?? AGORA,
  timeZone: "America/Sao_Paulo",
});
const semanas = (c: Caso) => proximasSemanas({ ...entrada(c), quantas: 4 });
const semana = (inicio: string, c: Caso) => semanas(c).find((s) => s.inicio === inicio)!;
const tipos = (inicio: string, c: Caso) => {
  const s = semana(inicio, c);
  return [s.ida?.tipo, s.volta?.tipo];
};

describe("marcar e desfazer", () => {
  it("linha 1: os dois trechos marcados; as outras semanas continuam iguais", () => {
    const s = semana("2027-01-14", { marcas: SEMANA });
    expect(s.ida).toEqual({ tipo: "sem-viagem", marcas: ["rio-2027-01-14"] });
    expect(s.volta).toEqual({ tipo: "sem-viagem", marcas: ["sp-2027-01-17"] });
    expect(tipos("2027-01-07", { marcas: SEMANA })).toEqual(["falta", "falta"]);
    expect(tipos("2027-01-21", { marcas: SEMANA })).toEqual(["falta", "falta"]);
  });

  it("linha 1: a semana marcada fica na lista até passar", () => {
    const inicio = (now: string) => semanas({ marcas: SEMANA, now })[0].inicio;
    expect(inicio("2027-01-18T15:00:00Z")).toBe("2027-01-14");
    expect(inicio("2027-01-19T15:00:00Z")).toBe("2027-01-21");
  });

  it("linha 2: a semana de trabalho no Rio é a volta de uma semana e a ida da outra", () => {
    const marcas = [paraSp("2027-01-17"), paraRio("2027-01-21")];
    expect(tipos("2027-01-14", { marcas })).toEqual(["falta", "sem-viagem"]);
    expect(tipos("2027-01-21", { marcas })).toEqual(["sem-viagem", "falta"]);
  });

  it("linha 3: o trecho que falta diz o que gravar para marcar", () => {
    expect(semana("2027-01-14", {}).ida).toMatchObject({
      tipo: "falta",
      trecho: { de: SP, para: RIO, dia: "2027-01-14" },
      soltar: [],
    });
  });

  it("mudar os dias do monitor não perde a marca: ela vale para a mesma semana", () => {
    const monitores: MonitorDaRotina[] = [
      MONITORES[0],
      {
        ...MONITORES[1],
        rule: { kind: "weekly", slots: [{ weekday: 5, from: "00:00", to: "23:59" }] },
      },
    ];
    expect(semana("2027-01-15", { marcas: SEMANA, monitores }).ida?.tipo).toBe("sem-viagem");
  });

  it("trocar a cidade do Perfil não perde a marca: o sentido é o das cidades", () => {
    const c = { marcas: SEMANA, casa: RIO };
    expect(tipos("2027-01-10", c)).toEqual(["falta", "sem-viagem"]);
    expect(tipos("2027-01-17", c)).toEqual(["sem-viagem", "falta"]);
  });
});

it("linha 4: o resumo de domingo não conta nem cita os marcados", () => {
  const now = "2027-01-10T12:00:00Z";
  const flights = [voo("2027-01-10T20:00", "SDU>CGH")];
  const de = (marcas: SemViagem[]) =>
    resumoDeDomingo({ achados: [], ...entrada({ marcas, flights, now }), monitores: [] })!;
  const [antes, depois] = [de([]), de(SEMANA)];
  expect(antes.title).toContain("faltam 6 trechos");
  expect(antes.body).toContain("Ida de 14 ou 15/01");
  expect(depois.title).toContain("faltam 4 trechos");
  expect(depois.body).not.toContain("14 ou 15/01");
  expect(depois.body).not.toContain("17 ou 18/01");
});

describe("passagem comprada", () => {
  const IDA = voo("2027-01-14T20:00", "CGH>SDU");

  it("linha 5: trecho comprado aparece comprado, mesmo com a marca", () => {
    expect(semana("2027-01-14", { marcas: SEMANA, flights: [IDA] }).ida).toMatchObject({
      tipo: "comprada",
      voo: IDA,
    });
  });

  it("linha 6: semana marcada e depois a ida comprada: a volta é cobrada", () => {
    expect(semana("2027-01-14", { marcas: SEMANA, flights: [IDA] }).volta).toMatchObject({
      tipo: "falta",
      soltar: ["rio-2027-01-14"],
    });
  });

  it("linha 6: vale também para a semana de trabalho, que pega duas linhas da lista", () => {
    const marcas = [paraSp("2027-01-17"), paraRio("2027-01-21")];
    const flights = [voo("2027-01-18T07:00", "SDU>CGH")];
    expect(semana("2027-01-21", { marcas, flights }).ida).toMatchObject({
      tipo: "falta",
      soltar: ["sp-2027-01-17"],
    });
  });

  it("para quem mora no Rio, comprar a volta não cobra a ida da semana seguinte", () => {
    const marcas = [paraRio("2027-01-14"), paraSp("2027-01-17"), paraRio("2027-01-21")];
    const flights = [voo("2027-01-14T20:00", "CGH>SDU")];
    expect(tipos("2027-01-17", { marcas, flights, casa: RIO })).toEqual([
      "sem-viagem",
      "sem-viagem",
    ]);
  });

  it("linha 7: com a ida comprada, marcar só a volta para a cobrança dela", () => {
    const c = { marcas: [paraSp("2027-01-17")], flights: [IDA] };
    expect(tipos("2027-01-14", c)).toEqual(["comprada", "sem-viagem"]);
  });
});

describe("achados da auditoria", () => {
  it("marcar de novo a ida seguinte não ressuscita a marca vencida da ida anterior", () => {
    const marcas = [...SEMANA, paraRio("2027-01-21")];
    const flights = [voo("2027-01-18T07:00", "SDU>CGH")];
    const seguinte = semana("2027-01-21", { marcas, flights }).ida;
    expect(semana("2027-01-14", { marcas, flights }).ida?.tipo).toBe("falta");
    // O que a ação apaga antes de gravar a marca nova.
    const soltar = seguinte?.tipo === "falta" ? seguinte.soltar : [];
    const depois = [...marcas.filter((m) => !soltar.includes(m.id)), paraRio("2027-01-21")];
    expect(semana("2027-01-21", { marcas: depois, flights }).ida?.tipo).toBe("sem-viagem");
    expect(semana("2027-01-14", { marcas: depois, flights }).ida?.tipo).toBe("falta");
  });

  it("desligar o monitor da ida comprada não ressuscita a marca da volta", () => {
    const flights = [voo("2027-01-14T20:00", "CGH>SDU")];
    const c = { marcas: SEMANA, flights, monitores: [MONITORES[0]] };
    const daVolta = semanas(c).find((s) => s.inicio === "2027-01-17");
    expect(daVolta).toMatchObject({ ida: null, volta: { tipo: "falta" } });
    // Sem a compra, a marca vale também com um monitor só.
    const semCompra = semanas({ ...c, flights: [] }).find((s) => s.inicio === "2027-01-17");
    expect(semCompra?.volta?.tipo).toBe("sem-viagem");
  });
});

describe("trecho cobrado só deixa de ser cobrado quando a pessoa pede", () => {
  // Cinco trechos seguidos, com todas as combinações de marcas e de compras.
  const TRECHOS = [
    { marca: paraRio("2027-01-14"), voo: voo("2027-01-14T20:00", "CGH>SDU") },
    { marca: paraSp("2027-01-17"), voo: voo("2027-01-18T07:00", "SDU>CGH") },
    { marca: paraRio("2027-01-21"), voo: voo("2027-01-21T20:00", "CGH>SDU") },
    { marca: paraSp("2027-01-24"), voo: voo("2027-01-25T07:00", "SDU>CGH") },
    { marca: paraRio("2027-01-28"), voo: voo("2027-01-28T20:00", "CGH>SDU") },
  ];
  const COMBINACOES = Array.from({ length: 32 }, (_, bits) =>
    TRECHOS.filter((_, i) => bits & (1 << i)),
  );
  const CASOS = COMBINACOES.slice(1).flatMap((m) =>
    COMBINACOES.map((c) => ({ marcas: m.map((t) => t.marca), comprados: c })),
  );
  type Comprados = (typeof CASOS)[number]["comprados"];

  /** Os trechos cobrados, com o que cada um solta ao ser marcado. */
  function cobrados(casa: string, marcas: SemViagem[], comprados: Comprados, ligados = MONITORES) {
    const marcado = leitorDasMarcas(
      rotinaDe(ligados, casa)!,
      marcas,
      comprados.map((t) => t.voo),
    );
    return new Map(
      TRECHOS.filter((t) => !comprados.includes(t)).flatMap(({ marca }) => {
        const m = marcado(marca.de === casa ? "ida" : "volta", marca.dia);
        return m.marcas.length ? [] : [[marca, m.soltar] as const];
      }),
    );
  }

  it.each([SP, RIO])("marcar um trecho não tira a cobrança de outro (Perfil: %s)", (casa) => {
    const erros: string[] = [];
    for (const { marcas, comprados } of CASOS) {
      const antes = cobrados(casa, marcas, comprados);
      for (const [marca, soltar] of antes) {
        const depois = cobrados(
          casa,
          [...marcas.filter((m) => m !== marca && !soltar.includes(m.id)), marca],
          comprados,
        );
        const sumiram = [...antes.keys()].filter((m) => !depois.has(m));
        if (sumiram.length !== 1 || sumiram[0] !== marca)
          erros.push(`${marca.dia}: ${sumiram.map((m) => m.dia).join()}`);
      }
    }
    expect(erros).toEqual([]);
  });

  it.each([SP, RIO])("desligar um monitor não tira a cobrança do outro (Perfil: %s)", (casa) => {
    const erros: string[] = [];
    for (const { marcas, comprados } of CASOS)
      for (const monitor of MONITORES) {
        const de = monitor.id === "para-sp" ? RIO : SP;
        const so = cobrados(casa, marcas, comprados, [monitor]);
        for (const marca of cobrados(casa, marcas, comprados).keys())
          if (marca.de === de && !so.has(marca)) erros.push(`${monitor.id} ${marca.dia}`);
      }
    expect(erros).toEqual([]);
  });
});

it("linha 8: semana marcada com feriado mostra 'Não viajo' e o nome do feriado", () => {
  const marcas = [paraRio("2027-02-04"), paraSp("2027-02-07")];
  const now = "2027-02-03T15:00:00Z";
  const s = semana("2027-02-04", { marcas, now });
  expect(s.volta?.tipo).toBe("sem-viagem");
  expect(s.feriados.join()).toContain("Carnaval");
});

describe("linha 9: os dias sem aviso de preço", () => {
  const datas = (c: Caso, rota = { origin: "CGH", destination: "SDU" }) => {
    const { rotina, flights, marcas } = entrada(c);
    return [...datasSemViagem({ rotina, voos: flights, marcas, rota })].sort();
  };

  it("os dois dias do trecho marcado, também por outro aeroporto da cidade", () => {
    expect(datas({ marcas: SEMANA })).toEqual(["2027-01-14", "2027-01-15"]);
    expect(datas({ marcas: SEMANA }, { origin: "GRU", destination: "GIG" })).toHaveLength(2);
    expect(datas({ marcas: SEMANA }, { origin: "SDU", destination: "CGH" })).toEqual([
      "2027-01-17",
      "2027-01-18",
    ]);
  });

  it("a marca que deixou de valer (linha 6) devolve os avisos", () => {
    const flights = [voo("2027-01-18T07:00", "SDU>CGH")];
    expect(datas({ marcas: SEMANA, flights })).toEqual([]);
  });

  it("rota fora da rotina, nada", () => {
    expect(datas({ marcas: SEMANA }, { origin: "CGH", destination: "SSA" })).toEqual([]);
  });
});
