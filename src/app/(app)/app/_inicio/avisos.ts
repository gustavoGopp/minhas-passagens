import { listChecks, type MonitorRow } from "@/lib/prices/repo";
import { trendOf } from "@/lib/prices/trend";
import { pendencias } from "@/lib/trips/pendencias";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { semValor } from "@/lib/trips/reports";
import { computeAlerts, type CreditRow } from "@/lib/trips/rules";

/** Monitores ativos cujo último preço está no alvo ou abaixo. */
export async function precosNoAlvo(userId: string, monitores: MonitorRow[]) {
  const ativos = monitores.filter((m) => m.active);
  const checagens = await listChecks(
    userId,
    ativos.map((m) => m.id),
    14,
  );
  return ativos.flatMap((m) => {
    const { last } = trendOf(checagens.filter((c) => c.monitor_id === m.id));
    return last != null && last <= m.target_cents
      ? [{ id: m.id, nome: m.name ?? `${m.origin} → ${m.destination}`, cents: last }]
      : [];
  });
}

/**
 * Todos os avisos de "Precisa de você", na ordem da lista. O Início mostra os
 * primeiros (`noInicio`); a tela /app/avisos mostra todos.
 */
export async function avisos(input: {
  userId: string;
  bookings: BookingRow[];
  flights: FlightRow[];
  credits: CreditRow[];
  monitores: MonitorRow[];
  homeCity: string | null;
  /** O próximo voo, cujo check-in o Início já mostra no alto (null: mostra todos). */
  proximoId: string | null;
  now: string;
}) {
  const { bookings, flights, credits, now } = input;
  return pendencias({
    alerts: computeAlerts({ bookings, flights, credits, now, homeCity: input.homeCity }),
    flights,
    credits,
    proximoId: input.proximoId,
    alvos: await precosNoAlvo(input.userId, input.monitores),
    semValor: bookings.filter(semValor).length,
  });
}
