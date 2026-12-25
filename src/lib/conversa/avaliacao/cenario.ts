/**
 * A pessoa inventada da prova da conversa: mora no Rio, trabalha em São Paulo e fala com o
 * app na sexta, 25/12/2026, às 11h. Nada aqui é de gente de verdade.
 */
import { holidaysAround } from "@/lib/holidays";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { SemViagem } from "@/lib/semanas/sem-viagem";
import { alertasDaPessoa } from "@/lib/semanas/repetidas";
import { proximasSemanas, rotinaDe, type PrecoVisto } from "@/lib/semanas/semanas";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { spendByMonth } from "@/lib/trips/reports";
import { montarContexto, SEMANAS_DA_CONVERSA, type MonitorDaConversa } from "../contexto";

export const AGORA = "2026-12-25T14:00:00Z";
const timeZone = "America/Sao_Paulo";

export const monitor = (
  id: string,
  { origin, destination, rule }: Pick<MonitorDaConversa, "origin" | "destination" | "rule">,
): MonitorDaConversa => ({
  id,
  name: null,
  active: true,
  origin,
  destination,
  rule,
  target_cents: 28000,
  margin_cents: null,
  margin_pct: null,
});
export const MONITORES = [
  monitor("monitor-ida", PONTE_AEREA.rioSp),
  monitor("monitor-volta", PONTE_AEREA.spRio),
];

type Compra = [
  id: string,
  sentido: "ida" | "volta",
  partida: string,
  companhia: string,
  reais: number,
  compradaEm: string,
];
/** As idas e voltas da tabela da prova; em novembro, R$ 990; de ônibus, R$ 420 no ano. */
const COMPRAS: Compra[] = [
  ["ida-27-12", "ida", "2026-12-27T10:00", "AD", 230, "2026-12-01"],
  ["volta-30-12", "volta", "2026-12-30T19:00", "AD", 240, "2026-12-01"],
  ["ida-04-01", "ida", "2027-01-04T07:00", "G3", 225, "2026-12-02"],
  ["volta-07-01", "volta", "2027-01-07T19:00", "G3", 238, "2026-12-02"],
  ["ida-11-01", "ida", "2027-01-11T07:30", "AD", 235, "2026-11-10"],
  ["volta-14-01", "volta", "2027-01-14T22:00", "BUS", 150, "2026-12-10"],
  ["ida-24-01", "ida", "2027-01-24T17:00", "BUS", 100, "2026-12-10"],
  ["volta-28-01-latam", "volta", "2027-01-28T19:00", "LA", 260, "2026-11-12"],
  ["volta-28-01-azul", "volta", "2027-01-28T21:00", "AD", 246, "2026-12-03"],
  ["ida-01-02", "ida", "2027-02-01T07:00", "G3", 250, "2026-11-20"],
  ["volta-04-02", "volta", "2027-02-04T22:30", "BUS", 170, "2026-12-15"],
  ["ida-15-03", "ida", "2027-03-15T07:00", "LA", 245, "2026-11-25"],
];

const passagem = ([id, , , airline, reais, purchased_on]: Compra): BookingRow => ({
  id,
  locator: "FICT01",
  airline,
  seller: airline === "BUS" ? "Buser" : null,
  channel: "airline",
  amount_cents: reais * 100,
  currency: "BRL",
  miles: null,
  taxes_cents: null,
  purchased_on,
  tag: "personal",
  status: "active",
  source: "manual",
  notes: null,
});
const trecho = ([id, sentido, partida, airline]: Compra): FlightRow => ({
  id,
  booking_id: id,
  airline,
  flight_number: airline === "BUS" ? null : "1234",
  origin: sentido === "ida" ? "SDU" : "CGH",
  destination: sentido === "ida" ? "CGH" : "SDU",
  departs_at: new Date(`${partida}:00-03:00`).toISOString(),
  arrives_at: null,
  passenger: "Pessoa Fictícia",
  checkin_done: false,
});

const preco = (monitorId: string, date: string, time: string, reais: number): PrecoVisto => ({
  monitorId,
  date,
  time,
  cents: reais * 100,
  vistoEm: "2026-12-24T18:00:00Z",
  comprar: null,
});
const PRECOS = [
  preco("monitor-ida", "2027-01-17", "18:10", 232),
  preco("monitor-ida", "2027-01-18", "07:05", 264),
  preco("monitor-volta", "2027-01-21", "20:10", 243),
  preco("monitor-volta", "2027-01-22", "08:00", 271),
];

/** Sem nada, é o cenário da prova; os testes tiram compras e acrescentam marcas e monitores. */
export function cenario(
  p: {
    semCompras?: string[];
    semUso?: Record<string, "nao_viajo" | "outro_jeito">;
    marcas?: SemViagem[];
    monitores?: MonitorDaConversa[];
    now?: string;
  } = {},
) {
  const compras = COMPRAS.filter(([id]) => !p.semCompras?.includes(id));
  const monitores = p.monitores ?? MONITORES;
  const now = p.now ?? AGORA;
  const bookings = compras.map(passagem);
  const flights = compras.map(trecho).map((f) => {
    const sem_uso = p.semUso?.[f.id];
    return sem_uso ? { ...f, sem_uso } : f;
  });
  const homeCity = "Rio de Janeiro";
  const rotina = rotinaDe(monitores, homeCity)!;
  const holidays = holidaysAround("2026-12-25", {
    uf: "RJ",
    city: "RJ-RJ",
    showOptional: true,
    tambem: [{ uf: "SP", city: "SP-SP" }],
  });
  return montarContexto({
    now,
    timeZone,
    bookings,
    flights,
    rotina,
    monitores,
    meses: spendByMonth(bookings),
    feriados: holidays,
    avisos: alertasDaPessoa({ bookings, flights, now, homeCity, rotina }),
    semanas: proximasSemanas({
      rotina,
      bookings,
      flights,
      precos: PRECOS,
      holidays,
      marcas: p.marcas,
      now,
      timeZone,
      quantas: SEMANAS_DA_CONVERSA,
    }),
  });
}

/** O código curto de uma viagem da tabela acima: "volta-07-01" → "v4". */
export const codigoDa = (c: ReturnType<typeof cenario>, id: string) =>
  `v${c.viagens.findIndex((f) => f.id === id) + 1}`;
/** O código da semana que contém o dia. */
export const semanaDo = (c: ReturnType<typeof cenario>, dia: string) =>
  `s${(c.semanas ?? []).findIndex((s) => s.inicio <= dia && dia <= s.fim) + 1}`;
