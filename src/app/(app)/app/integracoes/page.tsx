import { Suspense } from "react";
import { GastoDaIA } from "@/components/gasto-da-ia";
import { SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic, type Provider } from "@/lib/integrations/repo";
import { PROVIDER_INFO } from "@/lib/integrations/providers";
import { GmailCard } from "./gmail-card";
import { IntegrationCard } from "./integration-card";

export const metadata = { title: "Integrações" };

/**
 * Integrações (visual A3, docs/DESIGN.md): o Gmail no bloco principal, com o único
 * botão cheio; depois as chaves, uma por linha, e o gasto com a leitura por IA.
 */
export default function IntegracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/conta">Mais</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Integrações</h1>
        <p className="text-texto-medio">
          Cada pessoa usa as próprias chaves. Elas ficam cifradas no banco, nunca chegam ao
          navegador, e o uso é cobrado só na sua conta de cada serviço.
        </p>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <GmailCard searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <IntegrationsList />
      </Suspense>
      <Suspense fallback={null}>
        <GastoDaIA />
      </Suspense>
    </main>
  );
}

async function IntegrationsList() {
  const user = await getCurrentUser();
  const current = await listIntegrationsPublic(user.id);
  const byProvider = new Map(current.map((c) => [c.provider, c]));
  const principais: Provider[] = ["travelpayouts", "resend", "anthropic"];
  // As fontes de preço opcionais ficam recolhidas (decisão do dono em 02/12).
  const opcionais: Provider[] = ["duffel", "serpapi"];
  const linha = (p: Provider) => (
    <IntegrationCard
      key={p}
      provider={p}
      info={PROVIDER_INFO[p]}
      current={byProvider.get(p) ?? null}
    />
  );
  return (
    <section aria-labelledby="chaves" className="flex flex-col gap-2">
      <SectionTitle id="chaves">Chaves</SectionTitle>
      <ul className="divide-linha border-linha flex flex-col divide-y border-y">
        {principais.map(linha)}
      </ul>
      <details className="group">
        <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
          <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
            ›
          </span>
          Outras fontes de preços (opcionais)
        </summary>
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          {opcionais.map(linha)}
        </ul>
      </details>
    </section>
  );
}
