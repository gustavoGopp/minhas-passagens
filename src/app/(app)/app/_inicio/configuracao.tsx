import Link from "next/link";
import { LinkButton, SectionTitle } from "@/components/ui";
import type { OnboardingStep } from "@/lib/onboarding";

/** Uma linha no fim do Início enquanto faltar passo: "Configuração: 2 de 5 passos". */
export function LinhaConfiguracao({ passos }: { passos: OnboardingStep[] }) {
  const feitos = passos.filter((p) => p.done).length;
  const proximo = passos.find((p) => !p.done);
  if (!proximo) return null;
  return (
    <Link
      href={proximo.href}
      className="border-linha hover:bg-fundo-sutil flex min-h-12 items-center justify-between gap-3 border-y py-2.5 text-sm"
    >
      <span className="text-texto-medio">
        Configuração: {feitos} de {passos.length} passos
      </span>
      <span className="text-apagado">
        Continuar <span aria-hidden>›</span>
      </span>
    </Link>
  );
}

/** Conta sem nenhuma passagem: o convite e os passos para começar. */
export function ContaNova({ passos }: { passos: OnboardingStep[] }) {
  const feitos = passos.filter((p) => p.done).length;
  return (
    <>
      <section
        aria-labelledby="convite"
        className="border-linha bg-superficie flex flex-col items-start gap-3 rounded-lg border p-4 sm:p-5"
      >
        <h2 id="convite" className="font-placa text-2xl font-semibold">
          Sua primeira passagem
        </h2>
        <p className="text-texto-medio">
          Cole o e-mail de confirmação, mande um print ou preencha à mão. O app avisa do check-in e
          de trecho faltando.
        </p>
        {/* No computador os dois caminhos já estão no menu lateral: não repete. */}
        <p className="text-apagado hidden text-sm lg:block">
          Comece por &ldquo;Nova passagem&rdquo;, no menu ao lado.
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:hidden">
          <LinkButton href="/app/passagens/nova">Nova passagem</LinkButton>
          <Link
            href="/app/passagens/importar"
            className="text-texto-forte inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
          >
            Importar do Gmail
          </Link>
        </div>
      </section>
      {feitos < passos.length ? (
        <section aria-labelledby="comece" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <SectionTitle id="comece">Comece por aqui</SectionTitle>
            <span className="text-apagado text-sm tabular-nums">
              {feitos} de {passos.length}
            </span>
          </div>
          <ol className="divide-linha border-linha flex flex-col divide-y border-y">
            {passos.map((p) => (
              <li key={p.key}>
                <Link
                  href={p.href}
                  className="hover:bg-fundo-sutil grid min-h-12 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 py-2.5"
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${
                      p.done ? "bg-sucesso text-superficie" : "border-linha-forte border-2"
                    }`}
                  >
                    {p.done ? "✓" : ""}
                  </span>
                  <span className="flex flex-col">
                    <span className={p.done ? "text-apagado line-through" : "text-texto-forte"}>
                      {p.title}
                      <span className="sr-only">{p.done ? " (feito)" : " (falta)"}</span>
                    </span>
                    <span className="text-apagado text-sm">{p.why}</span>
                  </span>
                  <span aria-hidden className="text-apagado">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
