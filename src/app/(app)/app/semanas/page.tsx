import { Suspense } from "react";
import { LinkButton, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listMonitors } from "@/lib/prices/repo";
import { semanasDaPessoa } from "@/lib/semanas/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { ListaDeSemanas } from "../_inicio/proximas-semanas";

export const metadata = { title: "Próximas semanas" };

const QUANTAS = 8;

/** As próximas 8 semanas da rotina: ida e volta compradas ou faltando, com o menor preço. */
export default function SemanasPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Próximas semanas</h1>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Semanas />
      </Suspense>
    </main>
  );
}

async function Semanas() {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const [{ bookings, flights }, feriados, monitores] = await Promise.all([
    listTrips(user.id),
    loadHolidayContext(user.id),
    listMonitors(user.id),
  ]);
  const homeCity = feriados.profile?.home_city ?? null;
  const timeZone = feriados.profile?.timezone || DEFAULT_TZ;
  const semanas = await semanasDaPessoa(await createSupabaseServerClient(), {
    userId: user.id,
    monitores,
    bookings,
    flights,
    holidays: feriados.holidays,
    homeCity,
    timeZone,
    now,
    quantas: QUANTAS,
  });
  if (semanas) return <ListaDeSemanas semanas={semanas} now={now} timeZone={timeZone} />;
  return (
    <section className="flex flex-col items-start gap-3">
      <p className="text-texto-medio">
        {homeCity
          ? "Esta tela usa os monitores de preço de toda semana. Crie um para a ida e um para a volta."
          : "Diga a cidade onde você mora para o app saber o que é ida e o que é volta."}
      </p>
      {homeCity ? (
        <LinkButton href="/app/monitor/novo">Novo monitor</LinkButton>
      ) : (
        <LinkButton href="/app/perfil">Abrir o perfil</LinkButton>
      )}
    </section>
  );
}
