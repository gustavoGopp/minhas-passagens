import { Suspense } from "react";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import { LinkButton, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { groupByLocalMonth, pastFlights, upcomingFlights } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";

export const metadata = { title: "Passagens" };

/** Lista de Passagens: todas as viagens, próximas e anteriores, por mês. */
export default function PassagensPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="lg:hidden">
        <Voltar href="/app">Início</Voltar>
      </div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Passagens</h1>
        <LinkButton href="/app/passagens/nova" variant="secondary" className="lg:hidden">
          + Nova
        </LinkButton>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando passagens…</p>}>
        <Lista />
      </Suspense>
    </main>
  );
}

async function Lista() {
  const user = await getCurrentUser();
  const { bookings, flights } = await listTrips(user.id);
  const now = new Date().toISOString();
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const proximas = upcomingFlights(flights, byId, now);
  const anteriores = pastFlights(flights, now);
  const anoAtual = Number(utcToLocal(now, DEFAULT_TZ).slice(0, 4));

  if (!flights.length)
    return (
      <section className="flex flex-col items-start gap-3">
        <p className="text-texto-forte">Nenhuma passagem ainda.</p>
        <p className="text-apagado text-sm">
          Cole o e-mail de confirmação, mande um print ou preencha à mão.
        </p>
        <LinkButton href="/app/passagens/nova">Nova passagem</LinkButton>
      </section>
    );

  const cancelada = (f: FlightRow) =>
    byId.get(f.booking_id)?.status === "cancelled" ? (
      <span className="text-erro">Cancelada</span>
    ) : undefined;

  return (
    <div className="flex flex-col gap-8 xl:grid xl:grid-cols-2 xl:items-start xl:gap-10">
      <Grupo id="proximas" titulo="Próximas" vazio="Nenhuma viagem marcada.">
        {groupByLocalMonth(proximas, anoAtual).map((g) => (
          <Mes key={g.mes} rotulo={g.rotulo}>
            {g.items.map((f) => (
              <li key={f.id}>
                <LinhaDeViagem f={f} companhia />
              </li>
            ))}
          </Mes>
        ))}
      </Grupo>
      <Grupo
        id="anteriores"
        titulo="Anteriores"
        conta={anteriores.length}
        vazio="Nenhuma viagem passada."
      >
        {groupByLocalMonth(anteriores, anoAtual).map((g) => (
          <Mes key={g.mes} rotulo={g.rotulo}>
            {g.items.map((f) => (
              <li key={f.id}>
                <LinhaDeViagem f={f} companhia nota={cancelada(f)} />
              </li>
            ))}
          </Mes>
        ))}
      </Grupo>
    </div>
  );
}

function Grupo({
  id,
  titulo,
  conta,
  vazio,
  children,
}: {
  id: string;
  titulo: string;
  conta?: number;
  vazio: string;
  children: React.ReactNode[];
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <SectionTitle id={id}>
        {titulo}
        {conta ? <span className="text-apagado ml-2 font-normal">{conta}</span> : null}
      </SectionTitle>
      {children.length ? children : <p className="text-apagado text-sm">{vazio}</p>}
    </section>
  );
}

function Mes({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <h3 className="text-apagado border-linha border-b pb-1 text-sm">{rotulo}</h3>
      <ul className="divide-linha flex flex-col divide-y">{children}</ul>
    </div>
  );
}
