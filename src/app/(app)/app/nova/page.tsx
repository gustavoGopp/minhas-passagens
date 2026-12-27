import Link from "next/link";
import { Suspense } from "react";
import { Abas } from "@/components/abas";
import { acaoDeLinha, Esperando, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { dataDoEndereco } from "@/lib/trips/data-do-endereco";
import { rotaDoEndereco } from "@/lib/trips/rota-do-endereco";
import { QueroComprar } from "../monitor/novo/tela";
import { ImportarDoGmail } from "../passagens/importar/tela";
import { NewBookingFlow } from "../passagens/nova/new-booking-flow";
import { ListaDeOnibus } from "../passagens/onibus/tela";

export const metadata = { title: "Nova passagem" };
// As ações da importação avançam a varredura por até ~40 s por chamada.
export const maxDuration = 60;

type Busca = Record<string, string | string[] | undefined>;

/**
 * Nova: a passagem que a pessoa comprou (texto, print, à mão, Gmail ou lista de ônibus) ou
 * a que ela quer comprar fora da rotina. O jeito vem no endereço (`?jeito=`).
 */
export default function NovaPage({ searchParams }: { searchParams: Promise<Busca> }) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<Esperando />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Conteudo({ searchParams }: { searchParams: Promise<Busca> }) {
  const busca = await searchParams;
  if (busca.jeito === "gmail") return <ImportarDoGmail />;
  if (busca.jeito === "onibus") return <ListaDeOnibus />;
  const quero = busca.jeito === "quero";
  return (
    <>
      <div className="flex flex-col gap-1">
        <Voltar href="/app/viagens">Viagens</Voltar>
        <h1 className="font-placa text-3xl font-bold">
          {quero ? "Quero comprar" : "Nova passagem"}
        </h1>
      </div>
      <Abas
        nome="O que você quer fazer"
        opcoes={[
          { href: "/app/nova", texto: "Já comprei", aberta: !quero },
          { href: "/app/nova?jeito=quero", texto: "Quero comprar", aberta: quero },
        ]}
      />
      <Suspense key={quero ? "quero" : "comprei"} fallback={<Esperando />}>
        {quero ? (
          <QueroComprar data={typeof busca.data === "string" ? busca.data : undefined} />
        ) : (
          <JaComprei busca={busca} />
        )}
      </Suspense>
    </>
  );
}

async function JaComprei({ busca }: { busca: Busca }) {
  const user = await getCurrentUser();
  const integrations = await listIntegrationsPublic(user.id);
  return (
    <>
      <NewBookingFlow
        hasKey={integrations.some((i) => i.provider === "anthropic")}
        rota={rotaDoEndereco(busca)}
        data={dataDoEndereco(busca)}
      />
      <Link href="/app/nova?jeito=gmail" className={`${acaoDeLinha} self-start`}>
        Importar do Gmail <span aria-hidden>›</span>
      </Link>
    </>
  );
}
