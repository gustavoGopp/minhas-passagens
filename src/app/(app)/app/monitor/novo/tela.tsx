import { getCurrentUser } from "@/lib/auth/current-user";
import { dataParaMonitor } from "@/lib/calendar/dia";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { diaComSemana } from "@/lib/prices/formulario";
import type { MonitorInput } from "@/lib/prices/schema";
import { PRICE_PROVIDERS, type PriceProviderId } from "@/lib/prices/types";
import { MonitorForm } from "../monitor-form";

/**
 * Valores do formulário vindo do Calendário (`?data=`): tipo "Datas fixas", com o
 * dia preenchido, e o resto igual ao formulário vazio. Nada é gravado até "Acompanhar o preço".
 */
function monitorNaData(dia: string, semanas: number): MonitorInput {
  return {
    name: "",
    kind: "dates",
    origin: "",
    destination: "",
    rule: { kind: "dates", ranges: [{ start: dia, end: dia, from: "00:00", to: "23:59" }] },
    horizon_weeks: semanas,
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

/** "Quero comprar", em Nova: o que olhar e até quanto pagar, fora da rotina. */
export async function QueroComprar({ data }: { data: string | undefined }) {
  const user = await getCurrentUser();
  const [integrations, ctx] = await Promise.all([
    listIntegrationsPublic(user.id),
    loadHolidayContext(user.id),
  ]);
  const providers = integrations
    .map((i) => i.provider)
    .filter((p): p is PriceProviderId => (PRICE_PROVIDERS as readonly string[]).includes(p));
  // Data de ontem, de hoje, de mais de um ano ou que não existe: o formulário abre vazio.
  const naData = dataParaMonitor(data, ctx.today);
  return (
    <>
      {naData ? (
        <p className="text-texto-medio">
          Para {diaComSemana(naData.dia)}. Diga de onde, para onde e até quanto pagar.
        </p>
      ) : null}
      <MonitorForm
        configuredProviders={providers}
        initial={naData ? monitorNaData(naData.dia, naData.semanas) : undefined}
        today={ctx.today}
        holidays={ctx.holidays}
      />
    </>
  );
}
