import { Suspense } from "react";
import { Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { dataParaMonitor } from "@/lib/calendar/dia";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import type { MonitorInput } from "@/lib/prices/schema";
import { PRICE_PROVIDERS, type PriceProviderId } from "@/lib/prices/types";
import { getProfile } from "@/lib/profiles/repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { MonitorForm } from "../monitor-form";

export const metadata = { title: "Novo monitor" };

type Params = Promise<{ data?: string }>;

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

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
  const [integrations, profile, params] = await Promise.all([
    listIntegrationsPublic(user.id),
    getProfile(user.id),
    searchParams,
  ]);
  const providers = integrations
    .map((i) => i.provider)
    .filter((p): p is PriceProviderId => (PRICE_PROVIDERS as readonly string[]).includes(p));
  const hoje = utcToLocal(new Date().toISOString(), profile?.timezone ?? DEFAULT_TZ).slice(0, 10);
  // Data de ontem, de hoje, de mais de um ano ou que não existe: o formulário abre vazio.
  const naData = dataParaMonitor(params.data, hoje);
  const semana = naData ? SEMANA[new Date(`${naData.dia}T12:00:00Z`).getUTCDay()] : "";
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
          Para {semana}, {naData.dia.slice(8, 10)}/{naData.dia.slice(5, 7)}. Confira origem, destino
          e horário antes de criar.
        </p>
      ) : null}
      <MonitorForm
        configuredProviders={providers}
        initial={naData ? monitorNaData(naData.dia, naData.semanas) : undefined}
      />
    </>
  );
}
