import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { airportTimeZone } from "@/lib/airports";
import { caminhoDaCompra } from "@/lib/comprar/link";
import { addDays, weekday } from "@/lib/holidays/dates";
import { filtrosDosHorarios, noHorarioSchema } from "@/lib/prices/rotina-no-google";
import { inWindows } from "@/lib/prices/rule";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import type { PrecoVisto, Rotina, Sentido } from "./semanas";

// Os preços da rotina: só o que o Google mostrou (dono, 28/12/2026). Vêm de dois lugares: a
// busca por data, que diz o voo (price_observations), e o calendário da manhã, que diz o
// preço de todas as datas nos horários da pessoa (google_do_dia.no_horario).

const DIA_MS = 86_400_000;
/** Teto de linhas por leitura (o mesmo da API do Supabase). */
const LIMITE = 1000;
/** Mais páginas do que isto é sinal de defeito: vira falha, nunca preço cortado calado. */
const PAGINAS = 20;
/** Preço mais velho do que isto não aparece. */
const VALE_DIAS = 3;

type MonitorDoSentido = Sentido["monitores"][number];

const observacaoSchema = z.object({
  monitor_id: z.string(),
  flight_date: z.string(),
  departs_local: z.string(),
  airline: z.string(),
  flight_number: z.string().nullable(),
  transfers: z.number(),
  price_cents: z.coerce.number(),
  observed_at: z.string(),
  origin: z.string().nullable(),
  destination: z.string().nullable(),
});
type Observacao = z.infer<typeof observacaoSchema>;

const calendarioSchema = z.object({
  origin: z.string().transform((s) => s.trim()),
  destination: z.string().transform((s) => s.trim()),
  flight_date: z.string(),
  visto_em: z.string(),
  no_horario: noHorarioSchema,
  voos: z.array(z.unknown()).nullable(),
  voos_com_conexao: z.array(z.unknown()).nullable(),
});
type DoCalendario = z.infer<typeof calendarioSchema>;

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

async function lerTudo<T>(schema: z.ZodType<T>, ler: (de: number, ate: number) => Pagina) {
  const linhas: T[] = [];
  for (let pagina = 0; pagina < PAGINAS; pagina++) {
    const { data, error } = await ler(pagina * LIMITE, (pagina + 1) * LIMITE - 1);
    if (error) throw new Error(`Falha ao ler os preços das semanas: ${error.message}`);
    linhas.push(...z.array(schema).parse(data ?? []));
    if ((data ?? []).length < LIMITE) return linhas;
  }
  throw new Error("Preços demais para as compras da semana.");
}

const monitoresDe = (r: Rotina | null): MonitorDoSentido[] =>
  [r?.ida, r?.volta].flatMap((s) => s?.monitores ?? []);

/** O monitor pode ter mudado depois da busca. Linha antiga não diz a rota: vale a de hoje. */
function cabeNoMonitor(m: MonitorDoSentido, o: Observacao, time: string): boolean {
  if ((o.origin ?? m.origin) !== m.origin) return false;
  if ((o.destination ?? m.destination) !== m.destination) return false;
  const dia = weekday(o.flight_date);
  return inWindows(
    time,
    m.slots.filter((s) => s.weekday === dia),
  );
}

/** Com o voo: o que a busca por data gravou para o monitor, a mais nova de cada data. */
function doVoo(m: MonitorDoSentido, o: Observacao): PrecoVisto {
  const time = o.departs_local.slice(11, 16);
  return {
    monitorId: o.monitor_id,
    date: o.flight_date,
    time,
    cents: o.price_cents,
    vistoEm: o.observed_at,
    airline: o.airline,
    // Com conexão, um número de voo só não diz a viagem inteira.
    comprar:
      o.transfers === 0
        ? caminhoDaCompra({
            origin: m.origin,
            destination: m.destination,
            date: o.flight_date,
            time,
            airline: o.airline,
            flightNumber: o.flight_number,
            cents: o.price_cents,
            monitorId: o.monitor_id,
          })
        : null,
  };
}

/**
 * O preço do Google em cada data da rotina, o mais novo dos últimos 3 dias. No mesmo dia, a
 * busca que abriu os voos vale mais do que o calendário. Funciona com o cliente da pessoa ou
 * com o do servidor (agendador). `paraComprar`: só voo direto, na rota e no horário que o
 * monitor tem hoje.
 */
export async function precosVistos(
  client: SupabaseClient,
  userId: string,
  rotina: Rotina | null,
  now: string,
  ate: string,
  { paraComprar = false }: { paraComprar?: boolean } = {},
): Promise<PrecoVisto[]> {
  const monitores = monitoresDe(rotina);
  if (!monitores.length) return [];
  const desde = new Date(Date.parse(now) - VALE_DIAS * DIA_MS).toISOString();
  const deOntem = addDays(now.slice(0, 10), -1);
  const [observadas, calendario] = await Promise.all([
    lerTudo(observacaoSchema, (de, fim) => {
      const busca = client
        .from("price_observations")
        .select(
          "monitor_id, flight_date, departs_local, airline, flight_number, transfers, price_cents, observed_at, origin, destination",
        )
        .eq("user_id", userId)
        .eq("provider", "serpapi")
        .in(
          "monitor_id",
          monitores.map((m) => m.id),
        )
        .gte("observed_at", desde)
        .gte("flight_date", deOntem)
        .lte("flight_date", ate);
      return (paraComprar ? busca.eq("transfers", 0) : busca)
        .order("observed_at", { ascending: false })
        .order("price_cents")
        .order("id")
        .range(de, fim);
    }),
    lerCalendario(client, userId, { desde: desde.slice(0, 10), de: deOntem, ate }),
  ]);
  return monitores.flatMap((m) => {
    const fuso = airportTimeZone(m.origin) ?? DEFAULT_TZ;
    // A primeira linha de cada data é a da última checagem, com o menor preço.
    const porData = new Map<string, PrecoVisto>();
    for (const o of observadas) {
      if (o.monitor_id !== m.id || porData.has(o.flight_date)) continue;
      if (paraComprar && !cabeNoMonitor(m, o, o.departs_local.slice(11, 16))) continue;
      porData.set(o.flight_date, doVoo(m, o));
    }
    if (paraComprar && m.allow_connections) return [...porData.values()];
    for (const c of noMonitor(calendario, m, now, desde)) {
      const voo = porData.get(c.flight_date);
      if (voo && utcToLocal(voo.vistoEm, fuso).slice(0, 10) >= c.visto_em) continue;
      // Os voos do dia já foram abertos e nenhum serviu: o preço do calendário não vale.
      if (m.allow_connections ? c.voos_com_conexao : c.voos) {
        porData.delete(c.flight_date);
        continue;
      }
      porData.set(c.flight_date, {
        monitorId: m.id,
        date: c.flight_date,
        time: null,
        cents: c.no_horario.centavos,
        vistoEm: c.no_horario.em,
        comprar: null,
      });
    }
    return [...porData.values()];
  });
}

const lerCalendario = (
  client: SupabaseClient,
  userId: string,
  p: { desde: string; de?: string; ate?: string; datas?: string[] },
) =>
  lerTudo(calendarioSchema, (de, fim) => {
    let busca = client
      .from("google_do_dia")
      .select("origin, destination, flight_date, visto_em, no_horario, voos, voos_com_conexao")
      .eq("user_id", userId)
      .not("no_horario", "is", null)
      .gte("visto_em", p.desde);
    if (p.de) busca = busca.gte("flight_date", p.de);
    if (p.ate) busca = busca.lte("flight_date", p.ate);
    if (p.datas) busca = busca.in("flight_date", p.datas);
    return busca.order("visto_em", { ascending: false }).order("id").range(de, fim);
  });

/** O calendário mais novo de cada data, pedido com a rota e os filtros de hoje do monitor. */
function noMonitor(linhas: DoCalendario[], m: MonitorDoSentido, now: string, desde: string) {
  const filtros = filtrosDosHorarios(m.slots, m);
  const vistas = new Set<string>();
  return linhas.filter((l) => {
    if (l.origin !== m.origin || l.destination !== m.destination) return false;
    if (!filtros.has(l.no_horario.filtro) || vistas.has(l.flight_date)) return false;
    const em = Date.parse(l.no_horario.em);
    if (em < Date.parse(desde) || em > Date.parse(now)) return false;
    vistas.add(l.flight_date);
    return true;
  });
}

const DIAS_DO_HISTORICO = 30;

/** O que o Google mostrou para estes dias nos últimos 30 dias, do mais novo para o mais antigo. */
export async function precosDosDias(
  client: SupabaseClient,
  userId: string,
  { sentido, datas, now }: { sentido: Sentido; datas: string[]; now: string },
): Promise<{ vistoEm: string; cents: number }[]> {
  const desde = new Date(Date.parse(now) - DIAS_DO_HISTORICO * DIA_MS).toISOString();
  const [observadas, calendario] = await Promise.all([
    client
      .from("price_observations")
      .select("observed_at, price_cents")
      .eq("user_id", userId)
      .eq("provider", "serpapi")
      .in(
        "monitor_id",
        sentido.monitores.map((m) => m.id),
      )
      .in("flight_date", datas)
      .gte("observed_at", desde)
      .order("observed_at", { ascending: false })
      .limit(LIMITE),
    lerCalendario(client, userId, { desde: desde.slice(0, 10), datas }),
  ]);
  if (observadas.error)
    throw new Error(`Falha ao ler os preços do trecho: ${observadas.error.message}`);
  const dosVoos = z
    .array(z.object({ observed_at: z.string(), price_cents: z.coerce.number() }))
    .parse(observadas.data ?? [])
    .map((o) => ({ vistoEm: o.observed_at, cents: o.price_cents }));
  const doCalendario = calendario
    .filter((l) => !l.voos && !l.voos_com_conexao)
    .filter((l) =>
      sentido.monitores.some(
        (m) =>
          m.origin === l.origin &&
          m.destination === l.destination &&
          filtrosDosHorarios(m.slots, m).has(l.no_horario.filtro),
      ),
    )
    .map((l) => ({ vistoEm: l.no_horario.em, cents: l.no_horario.centavos }));
  return [...dosVoos, ...doCalendario].sort((a, b) => b.vistoEm.localeCompare(a.vistoEm));
}
