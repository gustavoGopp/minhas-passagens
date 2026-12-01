import Link from "next/link";
import { Suspense } from "react";
import { OfflineSync } from "@/components/offline-sync";
import { LinkButton } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount } from "@/lib/mail/accounts";
import { offlineSnapshot } from "@/lib/offline";
import { onboardingSteps } from "@/lib/onboarding";
import { listChecks, listMonitors, type MonitorRow } from "@/lib/prices/repo";
import { trendOf } from "@/lib/prices/trend";
import { loadHolidayContext } from "@/lib/holidays/context";
import { holidaysNearFlight } from "@/lib/notify/holiday-events";
import { listCredits } from "@/lib/trips/credits-repo";
import { pendencias } from "@/lib/trips/pendencias";
import { listTrips } from "@/lib/trips/repo";
import { computeAlerts } from "@/lib/trips/rules";
import { upcomingFlights } from "@/lib/trips/summary";
import { ContaNova, LinhaConfiguracao } from "./_inicio/configuracao";
import { Depois } from "./_inicio/depois";
import { PrecisaDeVoce } from "./_inicio/precisa-de-voce";
import { ProximaViagem } from "./_inicio/proxima-viagem";

export const metadata = { title: "Início" };

/**
 * Início (visual A3, docs/DESIGN.md): o próximo voo, o que precisa de você e as
 * próximas viagens. Todas as viagens ficam em Passagens; feriadões, no Calendário;
 * números do mês, em Gastos.
 */
export default function AppHome() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Início</h1>
        {/* No computador, "Nova passagem" e "Importar do Gmail" ficam no menu lateral. */}
        <div className="flex items-center gap-2 lg:hidden">
          <Link
            href="/app/passagens/importar"
            className="text-apagado hover:text-texto-forte inline-flex min-h-11 items-center px-2 text-sm"
          >
            Importar do Gmail
          </Link>
          <LinkButton href="/app/passagens/nova" variant="secondary">
            + Nova
          </LinkButton>
        </div>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando passagens…</p>}>
        <Painel />
      </Suspense>
    </main>
  );
}

/** Monitores ativos cujo último preço está no alvo ou abaixo. */
async function precosNoAlvo(userId: string, monitores: MonitorRow[]) {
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
    const nomes = [...new Set(holidaysNearFlight(feriados.holidays, f).map((h) => h.name))];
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
  const linhas = pendencias({
    alerts: computeAlerts({
      bookings,
      flights,
      credits,
      now,
      homeCity: profile?.home_city ?? null,
    }),
    flights,
    credits,
    proximoId: proximo?.id ?? null,
    alvos: await precosNoAlvo(user.id, monitores),
  });

  return (
    <>
      {offline}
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
        <PrecisaDeVoce linhas={linhas} />
        <Depois viagens={proximas.slice(1, 5)} nota={perto} />
      </div>
      <LinhaConfiguracao passos={passos} />
    </>
  );
}
