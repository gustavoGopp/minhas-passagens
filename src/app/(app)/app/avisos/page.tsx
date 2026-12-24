import { Suspense } from "react";
import { Esperando, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listMonitors } from "@/lib/prices/repo";
import { listCredits } from "@/lib/trips/credits-repo";
import { listTrips } from "@/lib/trips/repo";
import { avisos, mudancasDoInicio } from "../_inicio/avisos";
import { PrecisaDeVoce } from "../_inicio/precisa-de-voce";

export const metadata = { title: "Precisa de você" };

/**
 * Todos os avisos de "Precisa de você" (decisão do dono em 02/12: o Início mostra
 * até 3). Aqui aparecem todos, com o segundo caminho ("Cheguei por outro meio").
 */
export default function AvisosPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Precisa de você</h1>
      </div>
      <Suspense fallback={<Esperando />}>
        <Lista />
      </Suspense>
    </main>
  );
}

async function Lista() {
  const user = await getCurrentUser();
  const [{ bookings, flights }, credits, feriados, monitores] = await Promise.all([
    listTrips(user.id),
    listCredits(user.id),
    loadHolidayContext(user.id),
    listMonitors(user.id),
  ]);
  const now = new Date().toISOString();
  const linhas = await avisos({
    userId: user.id,
    bookings,
    flights,
    credits,
    monitores,
    homeCity: feriados.profile?.home_city ?? null,
    holidays: feriados.holidays,
    proximoId: null,
    mudancas: await mudancasDoInicio(user.id, { bookings, flights }, now),
    now,
  });
  return <PrecisaDeVoce linhas={linhas} titulo={false} />;
}
