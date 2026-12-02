import { Suspense } from "react";
import { GastoDaIA } from "@/components/gasto-da-ia";
import { SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { PROVIDER_INFO } from "@/lib/integrations/providers";
import { listIntegrationsPublic, type IntegrationPublic } from "@/lib/integrations/repo";
import { CHAVES_OPCIONAIS, CHAVES_PRINCIPAIS } from "@/lib/integrations/situacao";
import { GmailCard } from "./gmail-card";
import { IntegrationCard } from "./integration-card";

export const metadata = { title: "Integrações" };

/**
 * Integrações (visual A3, docs/DESIGN.md): o Gmail como bloco principal e as chaves
 * em linhas, na ordem de uso; as fontes de preço opcionais ficam recolhidas.
 */
export default function IntegracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string }>;
}) {
  return (
    <main className="flex flex-col gap-6">
      <Voltar href="/app/conta">Mais</Voltar>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Integrações</h1>
        <p className="text-texto-medio">
          Cada chave é sua: fica cifrada, nunca chega ao navegador, e o custo vai para a sua conta
          de cada serviço.
        </p>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <GmailCard searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Chaves />
      </Suspense>
    </main>
  );
}

const lista = "divide-linha border-linha flex flex-col divide-y border-y";

async function Chaves() {
  const user = await getCurrentUser();
  const atuais = new Map(
    (await listIntegrationsPublic(user.id)).map((c): [string, IntegrationPublic] => [
      c.provider,
      c,
    ]),
  );
  return (
    <section aria-labelledby="chaves" className="flex flex-col gap-2">
      <SectionTitle id="chaves">Chaves</SectionTitle>
      <ul className={lista}>
        {CHAVES_PRINCIPAIS.map((p) => (
          <IntegrationCard
            key={p}
            provider={p}
            info={PROVIDER_INFO[p]}
            current={atuais.get(p) ?? null}
          >
            {p === "anthropic" ? (
              <Suspense fallback={null}>
                <GastoDaIA />
              </Suspense>
            ) : null}
          </IntegrationCard>
        ))}
      </ul>
      <details className="group">
        <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
          <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
            ›
          </span>
          Outras fontes de preços (opcionais)
        </summary>
        <ul className={lista}>
          {CHAVES_OPCIONAIS.map((p) => (
            <IntegrationCard
              key={p}
              provider={p}
              info={PROVIDER_INFO[p]}
              current={atuais.get(p) ?? null}
            />
          ))}
        </ul>
      </details>
    </section>
  );
}
