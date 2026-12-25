import "server-only";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listMonitors } from "@/lib/prices/repo";
import { semanasDaPessoa } from "@/lib/semanas/repo";
import { alertasDaPessoa } from "@/lib/semanas/repetidas";
import { rotinaDe } from "@/lib/semanas/semanas";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listCredits, listCreditUses } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { spendByMonth } from "@/lib/trips/reports";
import { listTrips } from "@/lib/trips/repo";
import { montarContexto, SEMANAS_DA_CONVERSA, type Contexto } from "./contexto";

/** Lê, com o cliente da própria pessoa, tudo que a conversa precisa saber. */
export async function carregarContexto(userId: string, now: string): Promise<Contexto> {
  const [{ bookings, flights }, feriados, monitores, creditos, usos] = await Promise.all([
    listTrips(userId),
    loadHolidayContext(userId),
    listMonitors(userId),
    listCredits(userId),
    listCreditUses(userId),
  ]);
  const homeCity = feriados.profile?.home_city ?? null;
  const timeZone = feriados.profile?.timezone || DEFAULT_TZ;
  const rotina = rotinaDe(monitores, homeCity);
  const semanas = await semanasDaPessoa(await createSupabaseServerClient(), {
    userId,
    monitores,
    bookings,
    flights,
    holidays: feriados.holidays,
    homeCity,
    timeZone,
    now,
    quantas: SEMANAS_DA_CONVERSA,
  });
  return montarContexto({
    now,
    timeZone,
    bookings,
    flights,
    semanas,
    rotina,
    monitores,
    meses: spendByMonth(bookings, creditos, usos),
    feriados: feriados.holidays,
    avisos: alertasDaPessoa({ bookings, flights, credits: creditos, now, homeCity, rotina }),
  });
}
