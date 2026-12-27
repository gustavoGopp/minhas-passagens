import Link from "next/link";
import { Suspense } from "react";
import { Janela } from "@/components/ceu";
import { acaoDeLinha, bloco, button, Esperando, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { lerVoo, type VooParaAbrir } from "@/lib/comprar/link";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { registrarFalha } from "@/lib/falhas";
import { loadHolidayContext } from "@/lib/holidays/context";
import { googleFlightsSearchUrl } from "@/lib/prices/buy-link";
import { formatFlightDate } from "@/lib/prices/alerts";
import { carregarComparador, tetoPara } from "@/lib/prices/historico";
import { getMonitor, listMonitors } from "@/lib/prices/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { airlineName } from "@/lib/trips/airlines";
import { AbrirCompra, type Comparacao } from "./abrir";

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

/** O que a tela precisa para opinar sobre o preço de agora, que só chega depois. */
async function comparacaoDe(userId: string, voo: VooParaAbrir): Promise<Comparacao | null> {
  const [supabase, monitores, ctx, doVoo] = await Promise.all([
    createSupabaseServerClient(),
    listMonitors(userId),
    loadHolidayContext(userId),
    voo.monitorId ? getMonitor(userId, voo.monitorId) : null,
  ]);
  // Para outra pessoa, o teto e o histórico de quem usa o app não dizem nada.
  if (doVoo && doVoo.para !== null) return null;
  const tetoCents = tetoPara(monitores, voo, voo.monitorId);
  if (tetoCents === null) return null;
  const comparador = await carregarComparador(supabase, userId, { monitores, ctx });
  return (
    comparador && {
      data: voo.date,
      hoje: ctx.today,
      tetoCents,
      pertoDeFeriado: comparador.pertoDeFeriado(voo.date),
      historico: comparador.historico(voo),
    }
  );
}

async function Voo({ busca }: { busca: Busca }) {
  const user = await getCurrentUser();
  const params = Object.fromEntries(
    Object.entries(await busca).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  const voo = lerVoo(params);
  if (!voo)
    return (
      <div className={`${bloco} flex flex-col items-start gap-3`}>
        <p className="text-texto-forte">Este link de voo está incompleto.</p>
        <Link href="/app/viagens" className={button.primary}>
          Ver os preços
        </Link>
      </div>
    );
  const companhia = airlineName(voo.airline);
  // Sem esperar: a opinião é um extra e não pode atrasar nem derrubar a compra.
  const comparacao = comparacaoDe(user.id, voo).catch(async (e) => {
    await registrarFalha("comprar:opiniao", e);
    return null;
  });
  return (
    <>
      <Cabecalho voo={voo} companhia={companhia} />
      <AbrirCompra
        params={params}
        visto={voo.cents}
        companhia={companhia}
        buscaDoDia={googleFlightsSearchUrl(voo)}
        comparacao={comparacao}
      />
      {voo.monitorId ? (
        <Link href={`/app/trecho/${voo.monitorId}`} className={`${acaoDeLinha} self-start`}>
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
