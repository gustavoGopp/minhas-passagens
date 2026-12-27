import { notFound, redirect } from "next/navigation";
import { Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMonitor } from "@/lib/prices/repo";
import { PRICE_PROVIDERS, type PriceProviderId } from "@/lib/prices/types";
import { MonitorForm } from "../monitor-form";

/** Editar um monitor fora da rotina (`?editar=1`). */
export async function EditarMonitor({ id }: { id: string }) {
  const user = await getCurrentUser();
  const [m, integrations, ctx] = await Promise.all([
    getMonitor(user.id, id),
    listIntegrationsPublic(user.id),
    loadHolidayContext(user.id),
  ]);
  if (!m) notFound();
  if (m.para !== null) redirect(`/app/pessoas/${id}?editar=1`);
  const providers = integrations
    .map((i) => i.provider)
    .filter((p): p is PriceProviderId => (PRICE_PROVIDERS as readonly string[]).includes(p));
  return (
    <>
      <Voltar solto href={`/app/trecho/${id}`}>
        Monitor
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">Editar monitor</h1>
      <MonitorForm
        id={id}
        configuredProviders={providers}
        today={ctx.today}
        holidays={ctx.holidays}
        initial={{
          name: m.name ?? "",
          kind: m.kind,
          origin: m.origin,
          destination: m.destination,
          rule: m.rule,
          horizon_weeks: m.horizon_weeks,
          target_cents: m.target_cents,
          margin_cents: m.margin_cents,
          margin_pct: m.margin_pct,
          airlines: m.airlines,
          allow_connections: m.allow_connections,
          max_duration_min: m.max_duration_min,
          frequency: m.frequency,
          provider: m.provider,
          active: m.active,
        }}
      />
    </>
  );
}
