import { Suspense } from "react";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import Link from "next/link";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import {
  lista,
  Estado,
  LinkButton,
  SectionTitle,
  Voltar,
  acaoDeLinha,
  Esperando,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { buscarViagens } from "@/lib/trips/busca";
import { notasDaLista } from "@/lib/trips/notas-da-lista";
import { computeAlerts } from "@/lib/trips/rules";
import { futureFlights, groupByLocalMonth, pastFlights } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";

export const metadata = { title: "Passagens" };

type Params = Promise<{ q?: string; salvas?: string }>;

/** Lista de Passagens: todas as viagens, próximas e anteriores, por mês, com busca (C16). */
export default function PassagensPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="-mb-5 lg:hidden">
        <Voltar href="/app">Início</Voltar>
      </div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-placa text-3xl font-bold">Passagens</h1>
        <LinkButton href="/app/passagens/nova" variant="secondary" className="lg:hidden">
          + Nova
        </LinkButton>
      </div>
      <AvisoDoEndereco busca={searchParams} tipo="passagens" parametro="salvas" />
      <Suspense fallback={<Esperando />}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Lista({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  const [{ bookings, flights }, params] = await Promise.all([listTrips(user.id), searchParams]);
  const now = new Date().toISOString();
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const q = (params.q ?? "").trim().slice(0, 60);
  const achadas = buscarViagens(flights, new Map(bookings.map((b) => [b.id, b.locator])), q);
  // A cancelada ou remarcada antes da data continua em Próximas, com a nota da situação.
  const proximas = futureFlights(achadas, now);
  const anteriores = pastFlights(achadas, now);
  const anoAtual = Number(utcToLocal(now, DEFAULT_TZ).slice(0, 4));
  // Só o que pede ação vira nota (decisão do dono em 02/12): check-in aberto e compra repetida.
  const notas = notasDaLista(computeAlerts({ bookings, flights, now }));
  const situacao = (f: FlightRow) => {
    const status = byId.get(f.booking_id)?.status;
    if (status === "cancelled")
      return (
        <span className="text-erro font-semibold">
          <span aria-hidden>✕ </span>Cancelada
        </span>
      );
    if (status === "rebooked")
      return (
        <span className="text-texto-medio">
          <span aria-hidden>↻ </span>Remarcada
        </span>
      );
    if (f.sem_uso) return <span className="text-texto-medio">Não vou usar</span>;
    return undefined;
  };
  const notaDe = (f: FlightRow) => {
    const fora = situacao(f);
    if (fora) return fora;
    const lista = notas.get(f.id);
    return lista?.length ? (
      <span className="flex flex-wrap gap-x-4">
        {lista.map((n) => (
          <Estado key={n.texto} tom={n.tom}>
            {n.texto}
          </Estado>
        ))}
      </span>
    ) : undefined;
  };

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

  if (q && !achadas.length)
    return (
      <>
        <Busca q={q} />
        <section className="flex flex-col items-start gap-1">
          <p className="text-texto-forte">Nada encontrado para “{q}”.</p>
          <p className="text-apagado text-sm">
            Procure pelo localizador, pelo código ou pela cidade do aeroporto, ou pela companhia.
          </p>
          <LimparBusca />
        </section>
      </>
    );

  return (
    <>
      <Busca q={q} />
      {q ? (
        <p className="text-apagado flex flex-wrap items-center gap-x-3 text-sm">
          {achadas.length} {achadas.length === 1 ? "trecho encontrado" : "trechos encontrados"} para
          “{q}”.
          <LimparBusca />
        </p>
      ) : null}
      <div className="flex flex-col gap-8 xl:grid xl:grid-cols-2 xl:items-start xl:gap-10">
        {!q || proximas.length ? (
          <Grupo id="proximas" titulo="Próximas" vazio="Nenhuma viagem marcada.">
            {groupByLocalMonth(proximas, anoAtual).map((g) => (
              <Mes key={g.mes} rotulo={g.rotulo}>
                {g.items.map((f) => (
                  <li key={f.id}>
                    <LinhaDeViagem f={f} companhia nota={notaDe(f)} />
                  </li>
                ))}
              </Mes>
            ))}
          </Grupo>
        ) : null}
        {!q || anteriores.length ? (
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
                    <LinhaDeViagem f={f} companhia compacta nota={situacao(f)} />
                  </li>
                ))}
              </Mes>
            ))}
          </Grupo>
        ) : null}
      </div>
    </>
  );
}

/** Busca por endereço (`?q=`): um formulário comum, que funciona sem JavaScript. */
function Busca({ q }: { q: string }) {
  return (
    <form method="get" action="/app/passagens" role="search" className="relative">
      <label htmlFor="busca" className="sr-only">
        Buscar por localizador, aeroporto ou companhia
      </label>
      <input
        id="busca"
        name="q"
        type="search"
        defaultValue={q}
        maxLength={60}
        placeholder="Buscar cidade, companhia ou código"
        className="bg-superficie text-texto-forte placeholder:text-apagado border-linha-forte min-h-12 w-full rounded-xl border pr-13 pl-4 text-base"
      />
      <button
        type="submit"
        aria-label="Buscar"
        className="text-ceu hover:text-texto-forte absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-xl"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8" />
        </svg>
      </button>
    </form>
  );
}

function LimparBusca() {
  return (
    <Link href="/app/passagens" className={acaoDeLinha}>
      Limpar busca
    </Link>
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
    <div className="flex flex-col gap-1.5">
      <h3 className="text-apagado px-1 text-sm">{rotulo}</h3>
      <ul className={lista}>{children}</ul>
    </div>
  );
}
