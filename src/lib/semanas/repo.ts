import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { caminhoDaCompra } from "@/lib/comprar/link";
import { registrarFalha } from "@/lib/falhas";
import { holidaysAround, overridesFromRows, type HolidayEvent } from "@/lib/holidays";
import { addDays, weekday } from "@/lib/holidays/dates";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { placarDoDomingo } from "@/lib/mentira/repo";
import { MAX_ATTEMPTS } from "@/lib/notify/delivery";
import type { NotifyEvent } from "@/lib/notify/events";
import { normalizeAirline } from "@/lib/prices/filter";
import { lerLinhaDoMonitor, MONITOR_COLS } from "@/lib/prices/linha";
import { inWindows } from "@/lib/prices/rule";
import {
  COLUNAS_DOS_FERIADOS,
  holidayPreferences,
  type PerfilDosFeriados,
} from "@/lib/profiles/repo";
import {
  comprasDaSemana,
  DIAS_A_FRENTE,
  type ComprasDaSemana,
  type MonitorComTeto,
} from "./compras";
import { lerMarcas } from "./sem-viagem-repo";
import { chaveDoResumo, diaDoResumo, resumoDeDomingo } from "./resumo";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { SEMANAS_DA_ROTINA } from "@/lib/rotina/rotina";
import { achadosDaPessoa } from "./tudo-certo-repo";
import { semUsoSchema } from "@/lib/trips/sem-uso";
import { utcToLocal } from "@/lib/trips/time";
import {
  PRECO_DO_GOOGLE_VALE_MS,
  PRECO_VALE_MS,
  proximasSemanas,
  rotinaDe,
  type MonitorDaRotina,
  type PrecoVisto,
  type Rotina,
  type Semana,
  type Sentido,
} from "./semanas";
import { voltaAtrasada, type VoltaAtrasada } from "./volta-atrasada";

const DIA_MS = 86_400_000;
/** Teto de linhas por leitura (o mesmo da API do Supabase). */
const LIMITE = 1000;
/** Mais páginas do que isto é sinal de defeito: vira falha, nunca preço cortado calado. */
const PAGINAS = 20;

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
  provider: z.string(),
});
type Observacao = z.infer<typeof observacaoSchema>;

const checagemSchema = z.object({
  monitor_id: z.string(),
  requests: z.number(),
  failed: z.number(),
});

const vooSchema = z.object({
  id: z.string(),
  booking_id: z.string(),
  airline: z.string(),
  flight_number: z.string().nullable(),
  origin: z.string(),
  destination: z.string(),
  departs_at: z.string(),
  arrives_at: z.string().nullable(),
  passenger: z.string().nullable(),
  checkin_done: z.boolean(),
  ignore_missing_leg: z.boolean(),
  ignore_missing_return: z.boolean(),
  sem_uso: semUsoSchema.nullable(),
  bookings: z.object({ id: z.string(), status: z.enum(["active", "cancelled", "rebooked"]) }),
});

/**
 * O menor preço de cada data, na última vez em que cada monitor a viu: até 3 dias atrás e,
 * se foi o Google que viu, até 14. A data sem preço recente da rotina usa o que as buscas de
 * feriadão da mesma rota viram. Funciona com o cliente da pessoa ou com o do servidor
 * (agendador). `soRecentes`: só os 3 dias, sem feriadão. `paraComprar`: só os 3 dias, voo
 * direto, na rota e no horário que o monitor tem hoje.
 */
export async function precosVistos(
  client: SupabaseClient,
  userId: string,
  rotina: Rotina | null,
  now: string,
  ate: string,
  { paraComprar = false, soRecentes = false }: { paraComprar?: boolean; soRecentes?: boolean } = {},
): Promise<PrecoVisto[]> {
  const monitores = new Map(
    [rotina?.ida, rotina?.volta].flatMap((s) => s?.monitores.map((m) => [m.id, m] as const) ?? []),
  );
  if (!monitores.size) return [];
  const feriadao = soRecentes
    ? null
    : await monitoresDeFeriadao(client, userId, [...monitores.values()]);
  const recentes = new Date(Date.parse(now) - PRECO_VALE_MS).toISOString();
  const doGoogle = new Date(Date.parse(now) - PRECO_DO_GOOGLE_VALE_MS).toISOString();
  const linhas: Observacao[] = [];
  for (let pagina = 0; ; pagina++) {
    if (pagina === PAGINAS) throw new Error("Preços demais para as compras da semana.");
    let busca = client
      .from("price_observations")
      .select(
        "monitor_id, flight_date, departs_local, airline, flight_number, transfers, price_cents, observed_at, origin, destination, provider",
      )
      .eq("user_id", userId)
      .in("monitor_id", [...monitores.keys(), ...(feriadao?.ids ?? [])])
      .gte("flight_date", addDays(now.slice(0, 10), -1))
      .lte("flight_date", ate);
    busca =
      paraComprar || soRecentes
        ? busca.gte("observed_at", recentes)
        : busca
            .gte("observed_at", doGoogle)
            .or(`observed_at.gte."${recentes}",provider.eq.serpapi`);
    if (paraComprar) busca = busca.eq("transfers", 0);
    const { data, error } = await busca
      .order("observed_at", { ascending: false })
      .order("price_cents")
      .order("id")
      .range(pagina * LIMITE, (pagina + 1) * LIMITE - 1);
    if (error) throw new Error(`Falha ao ler os preços das semanas: ${error.message}`);
    linhas.push(...z.array(observacaoSchema).parse(data ?? []));
    if ((data ?? []).length < LIMITE) break;
  }
  // A primeira linha de cada data é a da última checagem, com o menor preço.
  const primeira = new Map<string, PrecoVisto>();
  const temRecente = new Set<string>();
  const guardar = (o: Observacao, rota: Sentido["monitores"][number]) => {
    const time = o.departs_local.slice(11, 16);
    primeira.set(`${o.monitor_id}|${o.flight_date}`, {
      monitorId: rota.id,
      date: o.flight_date,
      time,
      cents: o.price_cents,
      vistoEm: o.observed_at,
      airline: o.airline,
      confirmado: o.provider === "serpapi",
      // Com conexão, um número de voo só não diz a viagem inteira.
      comprar:
        o.transfers === 0
          ? caminhoDaCompra({
              origin: rota.origin,
              destination: rota.destination,
              date: o.flight_date,
              time,
              airline: o.airline,
              flightNumber: o.flight_number,
              cents: o.price_cents,
              monitorId: rota.id,
            })
          : null,
    });
  };
  const ehRecente = (o: Observacao) => Date.parse(o.observed_at) >= Date.parse(recentes);
  for (const o of linhas) {
    const rota = monitores.get(o.monitor_id);
    if (!rota || primeira.has(`${o.monitor_id}|${o.flight_date}`)) continue;
    // Em 14 dias a pessoa pode ter trocado o horário da rotina.
    if ((paraComprar || !ehRecente(o)) && !cabeNoMonitor(rota, o)) continue;
    guardar(o, rota);
    if (ehRecente(o)) temRecente.add(`${rota.origin}|${rota.destination}|${o.flight_date}`);
  }
  for (const o of linhas) {
    if (monitores.has(o.monitor_id) || primeira.has(`${o.monitor_id}|${o.flight_date}`)) continue;
    const rota = feriadao?.rotaDe(o);
    if (!rota || temRecente.has(`${rota.origin}|${rota.destination}|${o.flight_date}`)) continue;
    guardar(o, rota);
  }
  return [...primeira.values()];
}

const feriadaoSchema = z.object({
  id: z.string(),
  kind: z.string(),
  origin: z.string().transform((s) => s.trim()),
  destination: z.string().transform((s) => s.trim()),
  airlines: z
    .array(z.string())
    .nullish()
    .transform((a) => (a ?? []).map(normalizeAirline)),
});

/**
 * As buscas de feriadão da pessoa nas rotas da rotina (dono, 28/12/2026: a volta de 25/03
 * dizia "ônibus" com a sexta barata já vista por elas). `rotaDe`: o monitor da rotina em que
 * o preço cabe (voo direto, dia, horário e companhia); é o teto dele que vale.
 */
async function monitoresDeFeriadao(
  client: SupabaseClient,
  userId: string,
  daRotina: Sentido["monitores"],
) {
  const { data, error } = await client
    .from("price_monitors")
    .select("id, kind, origin, destination, airlines")
    .eq("user_id", userId)
    .eq("active", true)
    .is("para", null)
    .in("kind", ["weekly", "holiday"]);
  if (error) throw new Error(`Falha ao ler as buscas de feriadão: ${error.message}`);
  const lidos = z.array(feriadaoSchema).parse(data ?? []);
  const companhias = new Map(lidos.map((m) => [m.id, m.airlines]));
  const mesmaRota = (a: { origin: string; destination: string }, b: typeof a) =>
    a.origin === b.origin && a.destination === b.destination;
  const feriadoes = new Map(
    lidos
      .filter((m) => m.kind === "holiday" && daRotina.some((r) => mesmaRota(m, r)))
      .map((m) => [m.id, m]),
  );
  return {
    ids: [...feriadoes.keys()],
    rotaDe(o: Observacao) {
      const m = feriadoes.get(o.monitor_id);
      if (!m || o.transfers !== 0) return undefined;
      return daRotina.find((r) => {
        const aceitas = companhias.get(r.id) ?? [];
        return (
          mesmaRota(m, r) &&
          cabeNoMonitor(r, o) &&
          (!aceitas.length || aceitas.includes(normalizeAirline(o.airline)))
        );
      });
    },
  };
}

const DIAS_DO_HISTORICO = 30;

/** Os preços já vistos para estes dias, nos últimos 30 dias, do mais novo para o mais antigo. */
export async function precosDosDias(
  client: SupabaseClient,
  userId: string,
  { monitores, datas, now }: { monitores: string[]; datas: string[]; now: string },
): Promise<{ vistoEm: string; cents: number }[]> {
  const { data, error } = await client
    .from("price_observations")
    .select("observed_at, price_cents")
    .eq("user_id", userId)
    .in("monitor_id", monitores)
    .in("flight_date", datas)
    .gte("observed_at", new Date(Date.parse(now) - DIAS_DO_HISTORICO * DIA_MS).toISOString())
    .order("observed_at", { ascending: false })
    .limit(LIMITE);
  if (error) throw new Error(`Falha ao ler os preços do trecho: ${error.message}`);
  return z
    .array(z.object({ observed_at: z.string(), price_cents: z.coerce.number() }))
    .parse(data ?? [])
    .map((o) => ({ vistoEm: o.observed_at, cents: o.price_cents }));
}

/** O monitor pode ter mudado depois da busca. Linha antiga não diz a rota: vale a de hoje. */
function cabeNoMonitor(m: Sentido["monitores"][number], o: Observacao): boolean {
  if ((o.origin ?? m.origin) !== m.origin) return false;
  if ((o.destination ?? m.destination) !== m.destination) return false;
  const dia = weekday(o.flight_date);
  return inWindows(
    o.departs_local.slice(11, 16),
    m.slots.filter((s) => s.weekday === dia),
  );
}

interface DaPessoa {
  userId: string;
  monitores: MonitorDaRotina[];
  bookings: BookingRow[];
  flights: FlightRow[];
  holidays: HolidayEvent[];
  homeCity: string | null;
  timeZone: string;
  now: string;
  quantas: number;
}

/**
 * As próximas semanas e a volta que passou sem compra; null se não há rotina. `adiante`: todas as semanas que Viagens mostra; os preços só vêm das `quantas`.
 */
export async function semanasEVolta(
  client: SupabaseClient,
  p: DaPessoa,
): Promise<{ semanas: Semana[]; adiante: Semana[]; volta: VoltaAtrasada | null } | null> {
  const rotina = rotinaDe(p.monitores, p.homeCity);
  if (!rotina) return null;
  const ate = addDays(p.now.slice(0, 10), (p.quantas + 1) * 7);
  const [precos, marcas] = await Promise.all([
    precosVistos(client, p.userId, rotina, p.now, ate),
    lerMarcas(client, p.userId),
  ]);
  return {
    semanas: proximasSemanas({ ...p, rotina, precos, marcas }),
    adiante: proximasSemanas({ ...p, rotina, precos, marcas, quantas: SEMANAS_DA_ROTINA }),
    volta: voltaAtrasada({ ...p, rotina, marcas }),
  };
}

/** As próximas semanas da pessoa, para as telas; null se não há rotina (sem monitor semanal). */
export async function semanasDaPessoa(
  client: SupabaseClient,
  p: DaPessoa,
): Promise<Semana[] | null> {
  return (await semanasEVolta(client, p))?.semanas ?? null;
}

/** As compras da semana, para a tela e a linha do Início; null se não há rotina. */
export async function comprasDaPessoa(
  client: SupabaseClient,
  p: {
    userId: string;
    monitores: MonitorComTeto[];
    bookings: BookingRow[];
    flights: FlightRow[];
    holidays: HolidayEvent[];
    homeCity: string | null;
    timeZone: string;
    now: string;
  },
): Promise<ComprasDaSemana | null> {
  const rotina = rotinaDe(p.monitores, p.homeCity);
  if (!rotina) return null;
  const [precos, monitores, marcas] = await Promise.all([
    precosDasCompras(client, p.userId, rotina, p.now),
    comFalhaParcial(client, p.userId, p.monitores, p.now),
    lerMarcas(client, p.userId),
  ]);
  return comprasDaSemana({ ...p, rotina, precos, monitores, marcas });
}

/** Os preços que valem para as sugestões: voo direto, até o último dia olhado. */
const precosDasCompras = (
  client: SupabaseClient,
  userId: string,
  rotina: Rotina | null,
  now: string,
) =>
  precosVistos(client, userId, rotina, now, addDays(now.slice(0, 10), DIAS_A_FRENTE), {
    paraComprar: true,
  });

/**
 * O monitor só guarda erro quando todas as consultas falham. Para dizer "nada para comprar",
 * metade perdida na última checagem já é falha.
 */
async function comFalhaParcial(
  client: SupabaseClient,
  userId: string,
  monitores: MonitorComTeto[],
  now: string,
): Promise<MonitorComTeto[]> {
  if (!monitores.length) return monitores;
  const { data, error } = await client
    .from("price_checks")
    .select("monitor_id, requests, failed")
    .eq("user_id", userId)
    .gte("checked_at", new Date(Date.parse(now) - 2 * DIA_MS).toISOString())
    .order("checked_at", { ascending: false })
    .limit(LIMITE);
  if (error) throw new Error(`Falha ao ler as checagens das compras: ${error.message}`);
  const checagens = z.array(checagemSchema).parse(data ?? []);
  return monitores.map((m) => {
    const ultima = checagens.find((c) => c.monitor_id === m.id);
    return !m.last_error && ultima && ultima.failed > 0 && ultima.failed * 2 >= ultima.requests
      ? { ...m, last_error: `${ultima.failed} de ${ultima.requests} consultas falharam.` }
      : m;
  });
}

/** A rotina da pessoa, para a checagem de preço; null sem monitor semanal ou cidade de casa. */
export async function rotinaDaPessoa(
  client: SupabaseClient,
  userId: string,
): Promise<Rotina | null> {
  const [monitores, perfil] = await Promise.all([
    monitoresDaRotina(client, userId),
    client.from("profiles").select("home_city").eq("id", userId).maybeSingle(),
  ]);
  if (perfil.error) throw new Error(`Falha ao ler a cidade de casa: ${perfil.error.message}`);
  return rotinaDe(monitores, (perfil.data?.home_city as string | null | undefined) ?? null);
}

/** Monitores ligados, com a regra conferida; o que está fora do formato fica de fora. */
export async function monitoresDaRotina(
  admin: SupabaseClient,
  userId: string,
): Promise<MonitorComTeto[]> {
  const { data, error } = await admin
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", userId)
    .eq("active", true)
    .eq("kind", "weekly")
    .is("para", null)
    .order("created_at");
  if (error) throw new Error(`Falha ao ler os monitores: ${error.message}`);
  const lidos: MonitorComTeto[] = [];
  for (const m of data ?? []) {
    try {
      lidos.push(lerLinhaDoMonitor(m));
    } catch (e) {
      await registrarFalha("agendador:regra-do-monitor", e);
    }
  }
  return lidos;
}

/** Os voos ativos da pessoa. A ida de ontem ainda é a ida desta semana: volta 7 dias. */
export async function voosDaRotina(client: SupabaseClient, userId: string, now: string) {
  const { data, error } = await client
    .from("flights")
    .select(
      "id, booking_id, airline, flight_number, origin, destination, departs_at, arrives_at, passenger, checkin_done, ignore_missing_leg, ignore_missing_return, sem_uso, bookings!inner(id, status)",
    )
    .eq("user_id", userId)
    .eq("bookings.status", "active")
    .gte("departs_at", new Date(Date.parse(now) - 7 * DIA_MS).toISOString())
    .order("departs_at")
    .limit(LIMITE);
  if (error) throw new Error(`Falha ao ler os voos da rotina: ${error.message}`);
  return z.array(vooSchema).parse(data ?? []);
}

export type PerfilDaRotina = PerfilDosFeriados & {
  id: string;
  timezone: string | null;
  home_city: string | null;
};

/** O que o agendador lê para montar as semanas da pessoa, menos os preços. */
export async function dadosDaRotina(admin: SupabaseClient, p: PerfilDaRotina, now: string) {
  const timeZone = p.timezone || DEFAULT_TZ;
  const [flights, monitores, ajustes, marcas] = await Promise.all([
    voosDaRotina(admin, p.id, now),
    monitoresDaRotina(admin, p.id),
    admin
      .from("holiday_overrides")
      .select("action, date, event_key, name, kind")
      .eq("user_id", p.id),
    lerMarcas(admin, p.id),
  ]);
  if (ajustes.error)
    throw new Error(`Falha ao ler os feriados da rotina: ${ajustes.error.message}`);
  return {
    timeZone,
    flights,
    bookings: flights.map((f) => f.bookings),
    monitores,
    marcas,
    rotina: rotinaDe(monitores, p.home_city),
    holidays: holidaysAround(
      utcToLocal(now, timeZone).slice(0, 10),
      holidayPreferences(p, lugaresDaRotina(monitores)),
      overridesFromRows(ajustes.data ?? []),
    ),
  };
}

/** Destes avisos, os que ainda podem sair: nem entregues, nem com as tentativas esgotadas. */
export async function aindaNaoSairam(
  admin: SupabaseClient,
  userId: string,
  chaves: string[],
): Promise<Set<string>> {
  const { data, error } = await admin
    .from("notification_log")
    .select("event_key, status, attempts")
    .eq("user_id", userId)
    .in("event_key", chaves);
  if (error) throw new Error(`notification_log: ${error.message}`);
  const acabaram = new Set(
    (data ?? [])
      .filter((l) => l.status === "sent" || Number(l.attempts) >= MAX_ATTEMPTS)
      .map((l) => String(l.event_key)),
  );
  return new Set(chaves.filter((c) => !acabaram.has(c)));
}

/** Até esta hora, falha nos preços espera o ciclo seguinte; depois, o resumo sai sem eles. */
const HORA_SEM_PRECO = "12:00";

async function precosDoResumo(
  admin: SupabaseClient,
  userId: string,
  d: { rotina: Rotina | null; monitores: MonitorComTeto[]; timeZone: string },
  now: string,
) {
  try {
    return {
      monitores: await comFalhaParcial(admin, userId, d.monitores, now),
      precos: await precosDasCompras(admin, userId, d.rotina, now),
    };
  } catch (e) {
    if (utcToLocal(now, d.timeZone).slice(11, 16) < HORA_SEM_PRECO) throw e;
    await registrarFalha("agendador:precos-do-resumo", e);
    // Com o erro em cada monitor, o resumo diz que não viu os preços, e não "nada para comprar".
    return {
      monitores: d.monitores.map((m) => ({ ...m, last_error: "leitura dos preços falhou" })),
      precos: [],
    };
  }
}

async function resumoDe(
  admin: SupabaseClient,
  p: PerfilDaRotina,
  now: string,
  pendenciasDe: PendenciasDe,
): Promise<NotifyEvent | null> {
  const dia = diaDoResumo(now, p.timezone || DEFAULT_TZ);
  if (!dia) return null;
  // O agendador roda a cada 5 minutos: depois que o resumo saiu, não refaz a conta.
  if (!(await aindaNaoSairam(admin, p.id, [chaveDoResumo(dia)])).size) return null;

  const dados = await dadosDaRotina(admin, p, now);
  const { rotina, monitores, timeZone } = dados;
  return resumoDeDomingo({
    ...dados,
    ...(await precosDoResumo(admin, p.id, { rotina, monitores, timeZone }, now)),
    achados: await listTrips(p.id, admin)
      .then((viagens) => achadosDaPessoa(admin, p.id, viagens))
      .catch(async (e) => {
        await registrarFalha("agendador:achados-do-resumo", e);
        return null;
      }),
    // Falha nas pendências ou no placar não tira o resumo.
    pendencias: await pendenciasDe(p.id).catch(async (e) => {
      await registrarFalha("agendador:pendencias-do-resumo", e);
      return [];
    }),
    placar: await placarDoDomingo(admin, p.id, { rotina, domingo: dia, timeZone }).catch(
      async (e) => {
        await registrarFalha("agendador:placar-da-mentira", e);
        return null;
      },
    ),
    now,
  });
}

/** O que esperou a semana inteira para entrar no resumo, uma linha cada. */
export type PendenciasDe = (userId: string) => Promise<string[]>;

/** Os perfis com o que a rotina precisa: a cidade de casa e os feriados que valem. */
export async function perfisDaRotina(admin: SupabaseClient): Promise<PerfilDaRotina[]> {
  const { data, error } = await admin
    .from("profiles")
    .select(`id, timezone, home_city, ${COLUNAS_DOS_FERIADOS}`);
  if (error) throw new Error(`Falha ao ler os perfis da rotina: ${error.message}`);
  return data ?? [];
}

/** O resumo de domingo devido agora, por pessoa. Falha de uma não tira o das outras. */
export async function avisosDoResumo(
  admin: SupabaseClient,
  now: string,
  pendenciasDe: PendenciasDe,
): Promise<Map<string, NotifyEvent[]>> {
  const avisos = new Map<string, NotifyEvent[]>();
  for (const p of await perfisDaRotina(admin)) {
    try {
      const resumo = await resumoDe(admin, p, now, pendenciasDe);
      if (resumo) avisos.set(p.id, [resumo]);
    } catch (e) {
      await registrarFalha("agendador:resumo-de-domingo", e);
    }
  }
  return avisos;
}
