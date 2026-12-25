import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { diffDays } from "@/lib/holidays/dates";
import { cidadeDe, diaDaPartida } from "@/lib/prices/resolvidas";
import { apagarMarcas, lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { planLegChanges, type BookingRow, type FlightRow, type rowsFromDraft } from "./draft";
import type { SemUso } from "./sem-uso";

type Rows = ReturnType<typeof rowsFromDraft>;

const BOOKING_COLS =
  "id, locator, airline, seller, channel, amount_cents, currency, miles, taxes_cents, purchased_on, tag, status, source, notes";
const FLIGHT_COLS =
  "id, booking_id, airline, flight_number, origin, destination, origin_place, destination_place, departs_at, arrives_at, passenger, checkin_done, ignore_missing_leg, ignore_missing_return, sem_uso";

export async function listTrips(
  userId: string,
  /** O agendador não tem sessão: passa o cliente do servidor. */
  client?: SupabaseClient,
): Promise<{ bookings: BookingRow[]; flights: FlightRow[] }> {
  const supabase = client ?? (await createSupabaseServerClient());
  const [b, f] = await Promise.all([
    supabase.from("bookings").select(BOOKING_COLS).eq("user_id", userId),
    supabase.from("flights").select(FLIGHT_COLS).eq("user_id", userId).order("departs_at"),
  ]);
  if (b.error) throw new Error(`Falha ao ler passagens: ${b.error.message}`);
  if (f.error) throw new Error(`Falha ao ler trechos: ${f.error.message}`);
  return { bookings: (b.data ?? []) as BookingRow[], flights: (f.data ?? []) as FlightRow[] };
}

/**
 * Quando cada passagem mudou pela última vez (ela ou um trecho dela), por id. O banco
 * carimba `updated_at` sozinho a cada gravação. A importação usa para não deixar um
 * e-mail antigo desfazer uma mudança mais nova.
 */
export async function ultimasMudancas(
  userId: string,
  client?: SupabaseClient,
): Promise<Map<string, string>> {
  const supabase = client ?? (await createSupabaseServerClient());
  const [b, f] = await Promise.all([
    supabase.from("bookings").select("id, updated_at").eq("user_id", userId),
    supabase.from("flights").select("booking_id, updated_at").eq("user_id", userId),
  ]);
  if (b.error) throw new Error(`Falha ao ler passagens: ${b.error.message}`);
  if (f.error) throw new Error(`Falha ao ler trechos: ${f.error.message}`);
  const out = new Map<string, string>();
  const anota = (id: string, quando: string) => {
    const atual = out.get(id);
    if (!atual || Date.parse(quando) > Date.parse(atual)) out.set(id, quando);
  };
  for (const x of b.data ?? []) anota(x.id, x.updated_at);
  for (const x of f.data ?? []) anota(x.booking_id, x.updated_at);
  return out;
}

export async function getTrip(userId: string, id: string) {
  const supabase = await createSupabaseServerClient();
  const [b, f] = await Promise.all([
    supabase.from("bookings").select(BOOKING_COLS).eq("user_id", userId).eq("id", id).maybeSingle(),
    supabase
      .from("flights")
      .select(FLIGHT_COLS)
      .eq("user_id", userId)
      .eq("booking_id", id)
      .order("departs_at"),
  ]);
  if (b.error) throw new Error(`Falha ao ler a passagem: ${b.error.message}`);
  if (f.error) throw new Error(`Falha ao ler trechos: ${f.error.message}`);
  if (!b.data) return null;
  return { booking: b.data as BookingRow, flights: (f.data ?? []) as FlightRow[] };
}

export async function createTrip(userId: string, rows: Rows): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("bookings")
    .insert({ ...rows.booking, user_id: userId })
    .select("id")
    .single();
  if (error) throw new Error(`Falha ao salvar a passagem: ${error.message}`);
  const id = data.id as string;
  const ins = await supabase.from("flights").insert(
    planLegChanges([], rows.flights).insert.map((f) => ({
      ...f,
      booking_id: id,
      user_id: userId,
    })),
  );
  if (ins.error) {
    const desfeita = await supabase.from("bookings").delete().eq("id", id).eq("user_id", userId);
    const sobra = desfeita.error
      ? ` A passagem ficou gravada sem trechos; apague-a na lista (${desfeita.error.message}).`
      : "";
    throw new Error(`Falha ao salvar os trechos: ${ins.error.message}.${sobra}`);
  }
  return id;
}

export async function updateTrip(userId: string, id: string, rows: Rows): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const up = await supabase
    .from("bookings")
    .update(rows.booking)
    .eq("id", id)
    .eq("user_id", userId);
  if (up.error) throw new Error(`Falha ao atualizar a passagem: ${up.error.message}`);

  const cur = await supabase
    .from("flights")
    .select("id, departs_at, flight_number, origin, destination, sem_uso")
    .eq("booking_id", id)
    .eq("user_id", userId);
  if (cur.error) throw new Error(`Falha ao ler trechos: ${cur.error.message}`);
  const plan = planLegChanges((cur.data ?? []) as FlightRow[], rows.flights);

  // Ordem segura sem transação: atualiza e insere antes de apagar, para a
  // passagem nunca ficar sem trechos se algo falhar no meio.
  for (const u of plan.update) {
    const r = await supabase.from("flights").update(u.fields).eq("id", u.id).eq("user_id", userId);
    if (r.error) throw new Error(`Falha ao atualizar trechos: ${r.error.message}`);
  }
  if (plan.insert.length) {
    const ins = await supabase
      .from("flights")
      .insert(plan.insert.map((f) => ({ ...f, booking_id: id, user_id: userId })));
    if (ins.error) throw new Error(`Falha ao atualizar trechos: ${ins.error.message}`);
  }
  if (plan.remove.length) {
    const del = await supabase.from("flights").delete().in("id", plan.remove).eq("user_id", userId);
    if (del.error) throw new Error(`Falha ao atualizar trechos: ${del.error.message}`);
  }
}

export async function setTripStatus(userId: string, id: string, status: BookingRow["status"]) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("bookings")
    .update({ status })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao mudar o status: ${error.message}`);
}

export async function deleteTrip(userId: string, id: string) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("bookings").delete().eq("id", id).eq("user_id", userId);
  if (error) throw new Error(`Falha ao apagar: ${error.message}`);
}

export async function setCheckin(userId: string, flightId: string, done: boolean) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("flights")
    .update({ checkin_done: done })
    .eq("id", flightId)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao marcar check-in: ${error.message}`);
}

/** "Vou de outro jeito" é viajar: o "Não viajo" daquele trecho, naquela semana, sai. */
async function soltarNaoViajo(
  supabase: SupabaseClient,
  userId: string,
  f: { origin: string; destination: string; departs_at: string },
) {
  const dia = diaDaPartida(f);
  // Como na leitura das marcas: valem para a semana mais próxima do dia.
  const doTrecho = (await lerMarcas(supabase, userId)).filter(
    (m) =>
      m.de === cidadeDe(f.origin) &&
      m.para === cidadeDe(f.destination) &&
      Math.abs(diffDays(m.dia, dia)) <= 3,
  );
  await apagarMarcas(
    supabase,
    userId,
    doTrecho.map((m) => m.id),
  );
}

/**
 * "Não vou usar" (./sem-uso.ts), ou `null` para "Vou usar, sim". Vale para todos os
 * passageiros do mesmo voo na mesma passagem. Só trecho que ainda não saiu; devolve os
 * trechos gravados, vazio se nenhum.
 */
export async function setSemUso(
  userId: string,
  flightId: string,
  value: SemUso | null,
): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const lido = await supabase
    .from("flights")
    .select("booking_id, origin, destination, departs_at")
    .eq("id", flightId)
    .eq("user_id", userId)
    .maybeSingle();
  if (lido.error) throw new Error(`Falha ao ler o trecho: ${lido.error.message}`);
  if (!lido.data) return [];
  const { booking_id, origin, destination, departs_at } = lido.data;
  const { data, error } = await supabase
    .from("flights")
    .update({ sem_uso: value })
    .eq("user_id", userId)
    .match({ booking_id, origin, destination, departs_at })
    .gt("departs_at", new Date().toISOString())
    .select("id");
  if (error) throw new Error(`Falha ao atualizar o trecho: ${error.message}`);
  if (value === "outro_jeito" && data?.length) await soltarNaoViajo(supabase, userId, lido.data);
  return (data ?? []).map((f) => String(f.id));
}

/** "Volto por outro meio": silencia o aviso de volta não comprada depois deste voo. */
export async function setIgnoreMissingReturn(userId: string, flightId: string, value: boolean) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("flights")
    .update({ ignore_missing_return: value })
    .eq("id", flightId)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao atualizar o trecho: ${error.message}`);
}

/** "Cheguei por outro meio": silencia o alerta de trecho faltando antes deste voo. */
export async function setIgnoreMissingLeg(userId: string, flightId: string, value: boolean) {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("flights")
    .update({ ignore_missing_leg: value })
    .eq("id", flightId)
    .eq("user_id", userId);
  if (error) throw new Error(`Falha ao atualizar o trecho: ${error.message}`);
}
