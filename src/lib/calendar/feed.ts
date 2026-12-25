/**
 * Calendário no celular: gerar o link e montar o .ics de quem tem o link.
 *
 * Usa a chave de serviço (lista curta em scripts/chave-de-servico.mjs): o
 * calendário do celular lê o link sem sessão de pessoa, e a pessoa não cria o
 * próprio link pelo navegador (docs/regras-de-acesso.md). Toda consulta é
 * filtrada pelo user_id que o link aponta, achado pela impressão digital.
 */
import "server-only";
import { registrarFalha } from "@/lib/falhas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { semUsoSchema } from "@/lib/trips/sem-uso";
import { buildCalendar, FEED_PAST_DAYS } from "./ics";
import { deveMarcarLeitura, hashFeedToken, newFeedToken, parseFeedParam } from "./link";

/** Cria ou troca o link da pessoa. Devolve o link: a única vez que ele existe em claro. */
export async function gerarLink(userId: string, now: string): Promise<string> {
  const token = newFeedToken();
  const { error } = await createSupabaseAdminClient()
    .from("calendar_feeds")
    .upsert(
      { user_id: userId, token_hash: hashFeedToken(token), created_at: now, last_fetched_at: null },
      { onConflict: "user_id" },
    );
  if (error) throw new Error(`Falha ao gerar o link do calendário: ${error.message}`);
  return token;
}

export type ResultadoDoCalendario = { status: 200; body: string } | { status: 404 };

/** Só informativo ("última leitura"): uma falha aqui vai para o registro, sem derrubar a resposta. */
async function marcarLeitura(userId: string, now: string) {
  const { error } = await createSupabaseAdminClient()
    .from("calendar_feeds")
    .update({ last_fetched_at: now })
    .eq("user_id", userId);
  if (error) await registrarFalha("calendario:leitura", error.message);
}

/** Monta o calendário de quem tem o link. Link desconhecido: 404, sem dizer o motivo. */
export async function carregarCalendario(
  param: string,
  appUrl: string,
  now: string,
): Promise<ResultadoDoCalendario> {
  const token = parseFeedParam(param);
  if (!token) return { status: 404 };
  const admin = createSupabaseAdminClient();
  const { data: feed, error } = await admin
    .from("calendar_feeds")
    .select("user_id, last_fetched_at")
    .eq("token_hash", hashFeedToken(token))
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler o link do calendário: ${error.message}`);
  if (!feed) return { status: 404 };

  const since = new Date(Date.parse(now) - (FEED_PAST_DAYS + 1) * 86_400_000).toISOString();
  const [bookings, flights] = await Promise.all([
    admin.from("bookings").select("id, status").eq("user_id", feed.user_id),
    admin
      .from("flights")
      .select(
        "id, booking_id, airline, flight_number, origin, destination, departs_at, arrives_at, updated_at, sem_uso",
      )
      .eq("user_id", feed.user_id)
      .gte("departs_at", since)
      .order("departs_at"),
  ]);
  if (bookings.error) throw new Error(`Falha ao ler passagens: ${bookings.error.message}`);
  if (flights.error) throw new Error(`Falha ao ler trechos: ${flights.error.message}`);
  if (deveMarcarLeitura(feed.last_fetched_at, now)) await marcarLeitura(feed.user_id, now);

  return {
    status: 200,
    body: buildCalendar({
      flights: (flights.data ?? []).map((f) => ({
        ...f,
        sem_uso: semUsoSchema.nullable().parse(f.sem_uso),
      })),
      bookings: (bookings.data ?? []).filter(
        (b): b is typeof b & { status: "active" | "cancelled" | "rebooked" } =>
          b.status === "active" || b.status === "cancelled" || b.status === "rebooked",
      ),
      appUrl,
      now,
    }),
  };
}
