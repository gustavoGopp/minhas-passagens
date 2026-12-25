import Link from "next/link";
import { Suspense } from "react";
import { Janela } from "@/components/ceu";
import { acaoDeLinha, bloco, button, Esperando, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { lerVoo, type VooParaAbrir } from "@/lib/comprar/link";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { googleFlightsSearchUrl } from "@/lib/prices/buy-link";
import { formatFlightDate } from "@/lib/prices/alerts";
import { airlineName } from "@/lib/trips/airlines";
import { AbrirCompra } from "./abrir";

export const metadata = { title: "Comprar" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

export default function ComprarPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="mx-auto flex w-full max-w-[800px] flex-col gap-6">
      <Voltar solto href="/app">
        Início
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">Comprar este voo</h1>
      <Suspense fallback={<Esperando />}>
        <Voo busca={searchParams} />
      </Suspense>
    </main>
  );
}

async function Voo({ busca }: { busca: Busca }) {
  await getCurrentUser();
  const params = Object.fromEntries(
    Object.entries(await busca).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  const voo = lerVoo(params);
  if (!voo)
    return (
      <div className={`${bloco} flex flex-col items-start gap-3`}>
        <p className="text-texto-forte">Este link de voo está incompleto.</p>
        <Link href="/app/monitor" className={button.primary}>
          Ver os preços
        </Link>
      </div>
    );
  const companhia = airlineName(voo.airline);
  return (
    <>
      <Cabecalho voo={voo} companhia={companhia} />
      <AbrirCompra
        params={params}
        visto={voo.cents}
        companhia={companhia}
        buscaDoDia={googleFlightsSearchUrl(voo)}
      />
      {voo.monitorId ? (
        <Link href={`/app/monitor/${voo.monitorId}`} className={`${acaoDeLinha} self-start`}>
          Ver outros preços <span aria-hidden>›</span>
        </Link>
      ) : null}
    </>
  );
}

function Cabecalho({ voo, companhia }: { voo: VooParaAbrir; companhia: string }) {
  return (
    <div className={`${bloco} flex items-center gap-4`}>
      <Janela origem={voo.origin} hora={voo.time} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-texto-forte font-semibold">
          {cidadeCurta(voo.origin)} → {cidadeCurta(voo.destination)}
        </span>
        <span className="text-apagado text-sm">
          {formatFlightDate(voo.date)} · {voo.origin} → {voo.destination}
        </span>
        <span className="text-apagado text-sm">
          {companhia} {voo.numero.slice(0, 2)} {voo.numero.slice(2)}
        </span>
      </div>
      <span className="font-placa text-texto-forte text-3xl font-bold tabular-nums">
        {voo.time}
      </span>
    </div>
  );
}
