import Link from "next/link";
import { Suspense } from "react";
import { SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { dataParaMonitor } from "@/lib/calendar/dia";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { diaComSemana } from "@/lib/prices/formulario";
import { listMonitors } from "@/lib/prices/repo";
import type { MonitorInput } from "@/lib/prices/schema";
import { PRICE_PROVIDERS, type PriceProviderId } from "@/lib/prices/types";
import { MonitorForm } from "../monitor-form";
import { temPonteAerea } from "../ponte-aerea";
import { PonteAereaForm } from "../ponte-aerea-form";

export const metadata = { title: "Novo monitor" };

type Params = Promise<{ data?: string }>;

/**
 * Valores do formulário vindo do Calendário (`?data=`): tipo "Datas fixas", com o
 * dia preenchido, e o resto igual ao formulário vazio. Nada é gravado até "Criar monitor".
 */
function monitorNaData(dia: string, semanas: number): MonitorInput {
  return {
    name: "",
    kind: "dates",
    origin: "SDU",
    destination: "CGH",
    rule: { kind: "dates", ranges: [{ start: dia, end: dia, from: "00:00", to: "23:59" }] },
    horizon_weeks: Math.max(8, semanas),
    target_cents: 40000,
    margin_cents: 5000,
    margin_pct: null,
    airlines: ["AD", "G3", "LA"],
    allow_connections: false,
    max_duration_min: null,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
  };
}

export default function NovoMonitorPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  const [integrations, ctx, params, monitores] = await Promise.all([
    listIntegrationsPublic(user.id),
    loadHolidayContext(user.id),
    searchParams,
    listMonitors(user.id),
  ]);
  const providers = integrations
    .map((i) => i.provider)
    .filter((p): p is PriceProviderId => (PRICE_PROVIDERS as readonly string[]).includes(p));
  // Data de ontem, de hoje, de mais de um ano ou que não existe: o formulário abre vazio.
  const naData = dataParaMonitor(params.data, ctx.today);
  return (
    <>
      {naData ? (
        <Voltar href={`/app/calendario?dia=${naData.dia}`}>Calendário</Voltar>
      ) : (
        <Voltar href="/app/monitor">Preços</Voltar>
      )}
      <h1 className="text-2xl font-semibold tracking-tight">Novo monitor</h1>
      {naData ? (
        <p className="text-texto-medio">
          Para {diaComSemana(naData.dia)}. Confira origem, destino e horário antes de criar.
        </p>
      ) : null}
      <MonitorForm
        configuredProviders={providers}
        initial={naData ? monitorNaData(naData.dia, naData.semanas) : undefined}
        today={ctx.today}
        holidays={ctx.holidays}
      />
      {naData ? null : <Atalhos jaTemPonte={temPonteAerea(monitores)} />}
    </>
  );
}

/**
 * Atalhos que moravam na tela Preços: a ponte aérea de uma vez e o piloto da fonte grátis.
 * Com os dois sentidos já criados, o atalho da ponte vira um link para eles (M4).
 */
function Atalhos({ jaTemPonte }: { jaTemPonte: boolean }) {
  return (
    <section className="border-linha flex flex-col gap-3 border-t pt-4" aria-labelledby="ponte">
      <SectionTitle id="ponte">Ponte aérea semanal, de uma vez</SectionTitle>
      {jaTemPonte ? (
        <Link
          href="/app/monitor"
          className="text-texto-medio hover:text-texto-forte inline-flex min-h-11 items-center self-start underline underline-offset-4"
        >
          Você já monitora a ponte aérea nos dois sentidos
          <span aria-hidden="true">&nbsp;›</span>
        </Link>
      ) : (
        <>
          <p className="text-apagado text-sm">
            Cria dois monitores: SDU → CGH (segunda até 8h ou domingo a partir de 12h) e CGH → SDU
            (quinta a partir de 18h ou sexta até 13h), Azul, Gol e LATAM, só voos diretos, pelas
            próximas 8 semanas, checando todo dia às 7h.
          </p>
          <PonteAereaForm />
        </>
      )}
      <Link
        href="/app/monitor/piloto"
        className="text-apagado hover:text-texto-forte inline-flex min-h-11 items-center self-start text-sm underline underline-offset-4"
      >
        Conferir quantas datas a fonte grátis cobre
      </Link>
    </section>
  );
}
