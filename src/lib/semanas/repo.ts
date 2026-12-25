import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { caminhoDaCompra } from "@/lib/comprar/link";
import { registrarFalha } from "@/lib/falhas";
import { holidaysAround, overridesFromRows, type HolidayEvent } from "@/lib/holidays";
import { addDays } from "@/lib/holidays/dates";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { placarDoDomingo } from "@/lib/mentira/repo";
import type { NotifyEvent } from "@/lib/notify/events";
import { lerLinhaDoMonitor, MONITOR_COLS } from "@/lib/prices/linha";
import {
  COLUNAS_DOS_FERIADOS,
  holidayPreferences,
  type PerfilDosFeriados,
} from "@/lib/profiles/repo";
import type { Trajeto } from "@/lib/prices/resolvidas";
import {
  comprasDaSemana,
  DIAS_A_FRENTE,
  type ComprasDaSemana,
  type MonitorComTeto,
} from "./compras";
import { datasSemViagem } from "./sem-aviso";
import { lerMarcas } from "./sem-viagem-repo";
import { chaveDoResumo, diaDoResumo, resumoDeDomingo } from "./resumo";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import {
  proximasSemanas,
  rotinaDe,
  type MonitorDaRotina,
  type PrecoVisto,
  type Rotina,
  type Semana,
} from "./semanas";

const DIA_MS = 86_400_000;
/** Teto de linhas por leitura (o mesmo da API do Supabase). */
const LIMITE = 1000;

const observacaoSchema = z.object({
  monitor_id: z.string(),
  flight_date: z.string(),
  departs_local: z.string(),
  airline: z.string(),
  flight_number: z.string().nullable(),
  transfers: z.number(),
  price_cents: z.coerce.number(),
  observed_at: z.string(),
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
  bookings: z.object({ id: z.string(), status: z.enum(["active", "cancelled", "rebooked"]) }),
});

/**
 * O menor preço de cada data, na última vez em que cada monitor a viu (até 3 dias atrás).
 * Funciona com o cliente da pessoa ou com o do servidor (agendador). `soDireto`: sem os
 * voos com conexão.
 */
export async function precosVistos(
  client: SupabaseClient,
  userId: string,
  rotina: Rotina | null,
  now: string,
  ate: string,
  { soDireto = false }: { soDireto?: boolean } = {},
): Promise<PrecoVisto[]> {
  const monitores = new Map(
    [rotina?.ida, rotina?.volta].flatMap((s) => s?.monitores.map((m) => [m.id, m] as const) ?? []),
  );
  if (!monitores.size) return [];
  let busca = client
    .from("price_observations")
    .select(
      "monitor_id, flight_date, departs_local, airline, flight_number, transfers, price_cents, observed_at",
    )
    .eq("user_id", userId)
    .in("monitor_id", [...monitores.keys()])
    .gte("observed_at", new Date(Date.parse(now) - 3 * DIA_MS).toISOString())
    .gte("flight_date", addDays(now.slice(0, 10), -1))
    .lte("flight_date", ate);
  if (soDireto) busca = busca.eq("transfers", 0);
  const { data, error } = await busca
    .order("observed_at", { ascending: false })
    .order("price_cents")
    .limit(LIMITE);
  if (error) throw new Error(`Falha ao ler os preços das semanas: ${error.message}`);
  // A primeira linha de cada data é a da última checagem, com o menor preço.
  const primeira = new Map<string, PrecoVisto>();
  for (const o of z.array(observacaoSchema).parse(data ?? [])) {
    const chave = `${o.monitor_id}|${o.flight_date}`;
    if (primeira.has(chave)) continue;
    const time = o.departs_local.slice(11, 16);
    const rota = monitores.get(o.monitor_id);
    primeira.set(chave, {
      monitorId: o.monitor_id,
      date: o.flight_date,
      time,
      cents: o.price_cents,
      vistoEm: o.observed_at,
      airline: o.airline,
      // Com conexão, um número de voo só não diz a viagem inteira.
      comprar:
        rota && o.transfers === 0
          ? caminhoDaCompra({
              origin: rota.origin,
              destination: rota.destination,
              date: o.flight_date,
              time,
              airline: o.airline,
              flightNumber: o.flight_number,
              cents: o.price_cents,
              monitorId: o.monitor_id,
            })
          : null,
    });
  }
  return [...primeira.values()];
}

/** As próximas semanas da pessoa, para as telas; null se não há rotina (sem monitor semanal). */
export async function semanasDaPessoa(
  client: SupabaseClient,
  p: {
    userId: string;
    monitores: MonitorDaRotina[];
    bookings: BookingRow[];
    flights: FlightRow[];
    holidays: HolidayEvent[];
    homeCity: string | null;
    timeZone: string;
    now: string;
    quantas: number;
  },
): Promise<Semana[] | null> {
  const rotina = rotinaDe(p.monitores, p.homeCity);
  if (!rotina) return null;
  const ate = addDays(p.now.slice(0, 10), (p.quantas + 1) * 7);
  const [precos, marcas] = await Promise.all([
    precosVistos(client, p.userId, rotina, p.now, ate),
    lerMarcas(client, p.userId),
  ]);
  return proximasSemanas({ ...p, rotina, precos, marcas });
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
  const [precos, marcas] = await Promise.all([
    precosDasCompras(client, p.userId, rotina, p.now),
    lerMarcas(client, p.userId),
  ]);
  return comprasDaSemana({ ...p, rotina, precos, marcas });
}

/** Os preços que valem para as sugestões: voo direto, até o último dia olhado. */
const precosDasCompras = (
  client: SupabaseClient,
  userId: string,
  rotina: Rotina | null,
  now: string,
) =>
  precosVistos(client, userId, rotina, now, addDays(now.slice(0, 10), DIAS_A_FRENTE), {
    soDireto: true,
  });

/**
 * Os dias em que a pessoa disse "Não viajo" nesta rota, para a checagem de preço.
 * `voos`: os trechos dela em passagens ativas.
 */
export async function diasSemAviso(
  client: SupabaseClient,
  userId: string,
  rota: { origin: string; destination: string },
  voos: Trajeto[],
): Promise<Set<string>> {
  const marcas = await lerMarcas(client, userId);
  if (!marcas.length) return new Set();
  const [monitores, perfil] = await Promise.all([
    monitoresDaRotina(client, userId),
    client.from("profiles").select("home_city").eq("id", userId).maybeSingle(),
  ]);
  if (perfil.error) throw new Error(`Falha ao ler a cidade de casa: ${perfil.error.message}`);
  const casa = (perfil.data?.home_city as string | null | undefined) ?? null;
  return datasSemViagem({ rotina: rotinaDe(monitores, casa), voos, marcas, rota });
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
      "id, booking_id, airline, flight_number, origin, destination, departs_at, arrives_at, passenger, checkin_done, ignore_missing_leg, ignore_missing_return, bookings!inner(id, status)",
    )
    .eq("user_id", userId)
    .eq("bookings.status", "active")
    .gte("departs_at", new Date(Date.parse(now) - 7 * DIA_MS).toISOString())
    .order("departs_at")
    .limit(LIMITE);
  if (error) throw new Error(`Falha ao ler os voos da rotina: ${error.message}`);
  return z.array(vooSchema).parse(data ?? []);
}

async function resumoDe(
  admin: SupabaseClient,
  p: PerfilDosFeriados & { id: string; timezone: string | null; home_city: string | null },
  now: string,
): Promise<NotifyEvent | null> {
  const timeZone = p.timezone || "America/Sao_Paulo";
  const dia = diaDoResumo(now, timeZone);
  if (!dia) return null;
  // O agendador roda a cada 5 minutos: depois que o resumo saiu, não refaz a conta.
  const saiu = await admin
    .from("notification_log")
    .select("id")
    .eq("user_id", p.id)
    .eq("event_key", chaveDoResumo(dia))
    .eq("status", "sent")
    .limit(1);
  if (saiu.error) throw new Error(`notification_log: ${saiu.error.message}`);
  if (saiu.data?.length) return null;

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
    throw new Error(`Falha ao ler os feriados do resumo: ${ajustes.error.message}`);
  const rotina = rotinaDe(monitores, p.home_city);
  return resumoDeDomingo({
    rotina,
    bookings: flights.map((f) => f.bookings),
    flights,
    monitores,
    precos: await precosDasCompras(admin, p.id, rotina, now),
    holidays: holidaysAround(
      dia,
      holidayPreferences(p, lugaresDaRotina(monitores)),
      overridesFromRows(ajustes.data ?? []),
    ),
    marcas,
    // Falha no placar não tira o resumo.
    placar: await placarDoDomingo(admin, p.id, { rotina, domingo: dia, timeZone }).catch(
      async (e) => {
        await registrarFalha("agendador:placar-da-mentira", e);
        return null;
      },
    ),
    now,
    timeZone,
  });
}

/** O resumo de domingo devido agora, por pessoa. Falha de uma não tira o das outras. */
export async function avisosDoResumo(
  admin: SupabaseClient,
  now: string,
): Promise<Map<string, NotifyEvent[]>> {
  const avisos = new Map<string, NotifyEvent[]>();
  const { data, error } = await admin
    .from("profiles")
    .select(`id, timezone, home_city, ${COLUNAS_DOS_FERIADOS}`);
  if (error) throw new Error(`Falha ao ler os perfis do resumo: ${error.message}`);
  for (const p of data ?? []) {
    try {
      const resumo = await resumoDe(admin, p, now);
      if (resumo) avisos.set(String(p.id), [resumo]);
    } catch (e) {
      await registrarFalha("agendador:resumo-de-domingo", e);
    }
  }
  return avisos;
}
