import { Suspense } from "react";
import { GastoDaIA } from "@/components/gasto-da-ia";
import { lista } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic, type Provider } from "@/lib/integrations/repo";
import { PROVIDER_INFO } from "@/lib/integrations/providers";
import { IntegrationCard } from "./integration-card";

/** "Chaves", em Ajustes: uma chave por linha e o gasto com a leitura por IA. */
export async function Chaves() {
  const user = await getCurrentUser();
  const current = await listIntegrationsPublic(user.id);
  const byProvider = new Map(current.map((c) => [c.provider, c]));
  const principais: Provider[] = ["travelpayouts", "resend", "anthropic"];
  // As fontes de preço opcionais ficam recolhidas (decisão do dono em 02/12).
  const opcionais: Provider[] = ["serpapi"];
  const linha = (p: Provider) => (
    <IntegrationCard
      key={p}
      provider={p}
      info={PROVIDER_INFO[p]}
      current={byProvider.get(p) ?? null}
    />
  );
  return (
    <div className="flex flex-col gap-2">
      <ul className={lista}>{principais.map(linha)}</ul>
      <p className="text-apagado text-sm">
        As chaves são suas e ficam cifradas. O uso é cobrado na sua conta de cada serviço.
      </p>
      <details className="group">
        <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
          <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
            ›
          </span>
          Outras fontes de preços (opcionais)
        </summary>
        <ul className={lista}>{opcionais.map(linha)}</ul>
      </details>
      <Suspense fallback={null}>
        <GastoDaIA />
      </Suspense>
    </div>
  );
}
