import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { holidaysAround, overridesFromRows } from "@/lib/holidays";
import { lugaresDaRotina } from "@/lib/holidays/lugares";
import { COLUNAS_DOS_FERIADOS, holidayPreferences } from "@/lib/profiles/repo";
import { monitoresDaRotina } from "@/lib/semanas/repo";
import { lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { rotinaDe } from "@/lib/semanas/semanas";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

/** A rotina, as marcas de "Não viajo" e os feriados da pessoa, com o cliente dela ou do servidor. */
export async function rotinaDaPessoa(client: SupabaseClient, userId: string, now: string) {
  const [perfil, monitores, ajustes, marcas] = await Promise.all([
    client
      .from("profiles")
      .select(`home_city, timezone, ${COLUNAS_DOS_FERIADOS}`)
      .eq("id", userId)
      .single(),
    monitoresDaRotina(client, userId),
    client
      .from("holiday_overrides")
      .select("action, date, event_key, name, kind")
      .eq("user_id", userId),
    lerMarcas(client, userId),
  ]);
  if (perfil.error) throw new Error(`Falha ao ler o perfil: ${perfil.error.message}`);
  if (ajustes.error) throw new Error(`Falha ao ler os feriados: ${ajustes.error.message}`);
  const homeCity = (perfil.data.home_city as string | null) ?? null;
  const timeZone = (perfil.data.timezone as string | null) || DEFAULT_TZ;
  return {
    homeCity,
    rotina: rotinaDe(monitores, homeCity),
    marcas,
    holidays: holidaysAround(
      utcToLocal(now, timeZone).slice(0, 10),
      holidayPreferences(perfil.data, lugaresDaRotina(monitores)),
      overridesFromRows(ajustes.data ?? []),
    ),
  };
}
