import Link from "next/link";
import { Suspense } from "react";
import { Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { dataDoEndereco } from "@/lib/trips/data-do-endereco";
import { rotaDoEndereco } from "@/lib/trips/rota-do-endereco";
import { NewBookingFlow } from "./new-booking-flow";

export const metadata = { title: "Nova passagem" };

type Busca = Promise<{
  de?: string | string[];
  para?: string | string[];
  data?: string | string[];
}>;

export default function NovaPassagemPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="flex flex-col gap-4">
      <Voltar href="/app/passagens">Passagens</Voltar>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">Nova passagem</h1>
        <Link
          href="/app/passagens/importar"
          className="text-texto-forte inline-flex min-h-11 items-center gap-1.5 text-sm font-medium underline underline-offset-4"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M12 4v10M8 10.5l4 4 4-4M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
          </svg>
          Importar do Gmail
        </Link>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Flow searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Flow({ searchParams }: { searchParams: Busca }) {
  const user = await getCurrentUser();
  const [integrations, busca] = await Promise.all([listIntegrationsPublic(user.id), searchParams]);
  const hasKey = integrations.some((i) => i.provider === "anthropic");
  return (
    <NewBookingFlow hasKey={hasKey} rota={rotaDoEndereco(busca)} data={dataDoEndereco(busca)} />
  );
}
