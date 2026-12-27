import { SectionTitle } from "@/components/ui";
import type { listCreditUses, listCredits } from "@/lib/trips/credits-repo";
import { creditBalances } from "@/lib/trips/reports";
import { formatBRL } from "@/lib/trips/summary";
import { CreditForm } from "./credit-form";
import { CreditList } from "./credit-list";

/** Créditos e reembolsos, em Dinheiro: quanto há em cada empresa, os registros e o formulário. */
export function Creditos({
  credits,
  usos,
  hoje,
}: {
  credits: Awaited<ReturnType<typeof listCredits>>;
  usos: Awaited<ReturnType<typeof listCreditUses>>;
  hoje: string;
}) {
  const porFornecedor = creditBalances(credits, hoje);
  return (
    <>
      <section aria-labelledby="registros" className="flex flex-col gap-2">
        <SectionTitle id="registros">Registros</SectionTitle>
        {porFornecedor.length > 1 ? (
          <ul className="text-texto-medio flex flex-col gap-1">
            {porFornecedor.map((b) => (
              <li key={b.label} className="flex justify-between gap-3">
                <span>{b.label}</span>
                <span className="tabular-nums">{formatBRL(b.cents)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <CreditList credits={credits} today={hoje} usos={usos} />
      </section>
      <section aria-labelledby="registrar" className="flex flex-col gap-3">
        <SectionTitle id="registrar">Registrar crédito ou reembolso</SectionTitle>
        <p className="text-apagado text-sm">
          Para ligar a uma passagem, registre pela página dela.
        </p>
        <CreditForm />
      </section>
    </>
  );
}
