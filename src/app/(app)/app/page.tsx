import { Suspense } from "react";
import { OfflineSync } from "@/components/offline-sync";
import { LinkButton, Esperando } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount } from "@/lib/mail/accounts";
import { offlineSnapshot } from "@/lib/offline";
import { onboardingSteps } from "@/lib/onboarding";
import { listMonitors } from "@/lib/prices/repo";
import { nomeDoFeriado } from "@/lib/holidays";
import { loadHolidayContext } from "@/lib/holidays/context";
import { holidaysNearFlight } from "@/lib/notify/holiday-events";
import { listCredits } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { noInicio } from "@/lib/trips/pendencias";
import { listTrips } from "@/lib/trips/repo";
import { semanasDaPessoa } from "@/lib/semanas/repo";
import { SEMANAS_A_FRENTE } from "@/lib/semanas/resumo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { upcomingFlights } from "@/lib/trips/summary";
import { avisos } from "./_inicio/avisos";
import { Conversa } from "./_inicio/conversa";
import { ContaNova, LinhaConfiguracao } from "./_inicio/configuracao";
import { Depois } from "./_inicio/depois";
import { PrecisaDeVoce } from "./_inicio/precisa-de-voce";
import { ProximaViagem } from "./_inicio/proxima-viagem";
import { ProximasSemanas } from "./_inicio/proximas-semanas";

export const metadata = { title: "Início" };

/**
 * Início (visual A3, docs/DESIGN.md): o campo para falar com o app (com a chave da
 * Anthropic cadastrada), o próximo voo, até 3 avisos de "Precisa de você"
 * (o resto em /app/avisos) e as próximas semanas da rotina, com o que falta comprar (sem
 * monitor semanal, as próximas viagens). Todas as viagens ficam em Passagens; feriadões, no Calendário;
 * números do mês, em Gastos.
 */
export default function AppHome() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Início</h1>
        {/* No computador, "Nova passagem" fica no menu lateral; "Importar do Gmail" mora em Nova. */}
        <LinkButton href="/app/passagens/nova" variant="secondary" className="lg:hidden">
          + Nova
        </LinkButton>
      </div>
      <Suspense fallback={<Esperando />}>
        <Painel />
      </Suspense>
    </main>
  );
}

async function Painel() {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const [{ bookings, flights }, credits, feriados, monitores, conta, integracoes] =
    await Promise.all([
      listTrips(user.id),
      listCredits(user.id),
      loadHolidayContext(user.id),
      listMonitors(user.id),
      getMailAccount(user.id).catch(() => null),
      listIntegrationsPublic(user.id),
    ]);
  const profile = feriados.profile;
  /** "Perto de Natal": a véspera de feriado muda o que a pessoa faz (aeroporto cheio). */
  const perto = (f: (typeof flights)[number]) => {
    const nomes = [...new Set(holidaysNearFlight(feriados.holidays, f).map(nomeDoFeriado))];
    return nomes.length ? `Perto de ${nomes.join(", ")}` : null;
  };
  const tem = (p: string) => integracoes.some((i) => i.provider === p);
  const passos = onboardingSteps({
    gmailActive: conta?.status === "active",
    hasAnthropic: tem("anthropic"),
    emailAlerts:
      Boolean((profile as { notify_email?: boolean } | null)?.notify_email) && tem("resend"),
    homeCity: Boolean(profile?.home_city),
    monitors: monitores.length,
  });
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const proximas = upcomingFlights(flights, byId, now);
  const offline = <OfflineSync snapshot={offlineSnapshot(proximas, byId, now)} />;

  if (!flights.length)
    return (
      <>
        {offline}
        <ContaNova passos={passos} />
      </>
    );

  const proximo = proximas[0];
  const homeCity = profile?.home_city ?? null;
  const timeZone = profile?.timezone || DEFAULT_TZ;
  const [todos, semanas] = await Promise.all([
    avisos({
      userId: user.id,
      bookings,
      flights,
      credits,
      monitores,
      homeCity,
      holidays: feriados.holidays,
      proximoId: proximo?.id ?? null,
      now,
    }),
    semanasDaPessoa(await createSupabaseServerClient(), {
      userId: user.id,
      monitores,
      bookings,
      flights,
      holidays: feriados.holidays,
      homeCity,
      timeZone,
      now,
      quantas: SEMANAS_A_FRENTE,
    }),
  ]);
  const { linhas, verTodos } = noInicio(todos);

  return (
    <>
      {offline}
      {tem("anthropic") ? <Conversa /> : null}
      {proximo ? (
        <ProximaViagem
          f={proximo}
          localizador={byId.get(proximo.booking_id)?.locator ?? null}
          empresa={byId.get(proximo.booking_id)?.seller ?? null}
          now={now}
          feriado={perto(proximo)}
        />
      ) : (
        <p className="text-apagado">Nenhuma viagem marcada.</p>
      )}
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
        <PrecisaDeVoce linhas={linhas} verTodos={verTodos} />
        {semanas ? (
          <ProximasSemanas semanas={semanas} now={now} timeZone={timeZone} />
        ) : (
          <Depois viagens={proximas.slice(1, 5)} nota={perto} />
        )}
      </div>
      <LinhaConfiguracao passos={passos} />
    </>
  );
}
