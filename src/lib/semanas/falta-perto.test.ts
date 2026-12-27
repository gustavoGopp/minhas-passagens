import { describe, expect, it } from "vitest";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { FlightRow } from "@/lib/trips/draft";
import { avisosDeFaltaPerto, estaNaHora } from "./falta-perto";
import { proximasSemanas, rotinaDe, type PrecoVisto } from "./semanas";
import type { SemViagem } from "./sem-viagem";

// Exemplo 4 dos 16 aprovados pelo dono em 26/12/2026: 7 dias antes de um trecho sem passagem,
// um aviso com o menor preço, mesmo acima do teto; um por semana de viagem, juntando ida e volta.
// https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss
const SP = "America/Sao_Paulo";
const NB = "\u00a0";
// Domingo, 07/02/2027, 9h em Brasília: a ida seguinte é de 14 ou 15/02.
const DOMINGO = "2027-02-07T12:00:00Z";
const MONITORES = [
  { id: "ida", active: true, ...PONTE_AEREA.rioSp },
  { id: "volta", active: true, ...PONTE_AEREA.spRio },
];
const ROTINA = rotinaDe(MONITORES, "Rio de Janeiro")!;

const preco = (over: Partial<PrecoVisto> = {}): PrecoVisto => ({
  monitorId: "ida",
  date: "2027-02-14",
  time: "18:05",
  cents: 39200,
  vistoEm: DOMINGO,
  comprar: "/app/comprar?dia=2027-02-14",
  ...over,
});
let n = 0;
const voo = (local: string, rota: string): FlightRow => ({
  id: `f${++n}`,
  booking_id: "ativa",
  airline: "G3",
  flight_number: null,
  origin: rota.split(">")[0],
  destination: rota.split(">")[1],
  departs_at: new Date(`${local}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
/** A semana que começa em 07/02 está resolvida. */
const DESTA_SEMANA = [voo("2027-02-07T18:00", "SDU>CGH"), voo("2027-02-11T19:00", "CGH>SDU")];

function avisos(
  o: {
    flights?: FlightRow[];
    precos?: PrecoVisto[];
    marcas?: SemViagem[];
    achados?: { de: string; para: string; dia: string }[];
    now?: string;
  } = {},
) {
  const now = o.now ?? DOMINGO;
  const semanas = proximasSemanas({
    rotina: ROTINA,
    bookings: [{ id: "ativa", status: "active" }],
    flights: [...DESTA_SEMANA, ...(o.flights ?? [])],
    precos: o.precos ?? [],
    holidays: [],
    marcas: o.marcas,
    now,
    timeZone: SP,
    quantas: 3,
  });
  return avisosDeFaltaPerto({
    semanas,
    achados: o.achados ?? [],
    tetoDe: () => 26000,
    now,
    timeZone: SP,
  });
}

describe("exemplo 4: 7 dias e sem passagem", () => {
  it("um aviso só, com a ida e a volta da semana e o menor preço de cada uma", () => {
    const [a, ...outros] = avisos({
      precos: [
        preco(),
        preco({ monitorId: "volta", date: "2027-02-18", time: "20:10", cents: 25500 }),
      ],
    });
    expect(outros).toEqual([]);
    expect(a).toMatchObject({
      key: "falta:2027-02-14",
      title: "Faltam a ida de 14 ou 15/02 e a volta de 18 ou 19/02",
      path: "/app/semanas?dia=2027-02-14",
      urgent: false,
    });
    expect(a.body).toBe(
      [
        "Faltam 7 dias. O mais barato nos seus horários:",
        `Ida: R$${NB}392, dom 14/02 às 18:05, acima do teto.`,
        `Volta: R$${NB}255, qui 18/02 às 20:10, dentro do teto.`,
      ].join("\n"),
    );
  });

  it("só a ida falta: o texto do exemplo, com Ver o voo e Não viajo", () => {
    const [a] = avisos({ flights: [voo("2027-02-18T19:00", "CGH>SDU")], precos: [preco()] });
    expect(a.title).toBe("Falta a ida de 14 ou 15/02");
    expect(a.body).toBe(
      `Faltam 7 dias. O mais barato nos seus horários: R$${NB}392, dom 14/02 às 18:05, acima do teto.`,
    );
    expect(a.botoes).toEqual([
      { rotulo: "Ver o voo", href: "/app/comprar?dia=2027-02-14" },
      { rotulo: "Não viajo", href: "/app/semanas?dia=2027-02-14" },
    ]);
  });

  it("sem preço nenhum, avisa do mesmo jeito e abre o monitor", () => {
    const [a] = avisos({ flights: [voo("2027-02-18T19:00", "CGH>SDU")] });
    expect(a.body).toBe("Faltam 7 dias. Ainda não vi preço nos seus horários.");
    expect(a.botoes?.[0]).toEqual({ rotulo: "Ver o voo", href: "/app/monitor/ida" });
  });

  it("com 8 dias, nada; com 1 dia e no próprio dia, a conta muda", () => {
    const volta = [voo("2027-02-18T19:00", "CGH>SDU")];
    expect(avisos({ flights: volta, now: "2027-02-06T12:00:00Z" })).toEqual([]);
    const em = (now: string) => avisos({ flights: volta, now })[0].body;
    expect(em("2027-02-13T12:00:00Z")).toMatch(/^Falta 1 dia\. /);
    expect(em("2027-02-14T12:00:00Z")).toMatch(/^É hoje\. /);
  });

  it("ida comprada e volta não: avisa 7 dias antes da volta", () => {
    const flights = [voo("2027-02-14T18:00", "SDU>CGH")];
    expect(avisos({ flights })).toEqual([]);
    const [a] = avisos({ flights, now: "2027-02-11T12:00:00Z" });
    expect(a).toMatchObject({ key: "falta:2027-02-14", title: "Falta a volta de 18 ou 19/02" });
  });

  it("'Não viajo' cala o trecho; a semana toda marcada não avisa", () => {
    const ida = { id: "a", de: "Rio de Janeiro", para: "São Paulo", dia: "2027-02-14" };
    const volta = { id: "b", de: "São Paulo", para: "Rio de Janeiro", dia: "2027-02-18" };
    expect(avisos({ marcas: [ida, volta] })).toEqual([]);
  });

  it("a passagem já está no Gmail, à espera da confirmação: não cobra a compra", () => {
    const achados = [
      { de: "GIG", para: "GRU", dia: "2027-02-15" },
      { de: "CGH", para: "SDU", dia: "2027-02-18" },
    ];
    expect(avisos({ achados: achados.slice(0, 1), now: DOMINGO })).toEqual([]);
    expect(avisos({ achados })).toEqual([]);
    // Outro sentido, ou outra semana, não conta.
    expect(avisos({ achados: [{ de: "CGH", para: "SDU", dia: "2027-02-25" }] })).toHaveLength(1);
  });
});

it("sai a partir das 8h, depois da checagem da manhã", () => {
  expect(estaNaHora("2027-02-07T10:59:00Z", SP)).toBe(false);
  expect(estaNaHora("2027-02-07T11:00:00Z", SP)).toBe(true);
});
