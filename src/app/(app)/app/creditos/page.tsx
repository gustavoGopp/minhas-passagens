import { Suspense } from "react";
import { Esperando, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { vouchersPendentes } from "@/lib/mail/vouchers-repo";
import { proximoVencimento, saldoTotal } from "@/lib/trips/creditos";
import { listCreditUses, listCredits } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { vezes } from "@/lib/trips/gastos";
import { creditBalances } from "@/lib/trips/reports";
import { formatBRL } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";
import { CreditForm } from "./credit-form";
import { CreditList } from "./credit-list";
import { VouchersDoEmail } from "./vouchers";

export const metadata = { title: "Créditos e reembolsos" };

/**
 * Créditos e reembolsos (visual A3, docs/DESIGN.md): o saldo para usar em destaque,
 * com o próximo vencimento; os registros em linhas; e o formulário, com o único
 * botão cheio da tela. No celular, a tela fica dentro de Mais.
 */
export default function CreditosPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="lg:hidden">
          <Voltar href="/app/conta">Mais</Voltar>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Créditos e reembolsos</h1>
      </div>
      <Suspense fallback={<Esperando />}>
        <Credits />
      </Suspense>
    </main>
  );
}

function ParaUsar({ credits, hoje }: { credits: Parameters<typeof saldoTotal>[0]; hoje: string }) {
  const total = saldoTotal(credits, hoje);
  const porFornecedor = creditBalances(credits, hoje);
  const proximo = proximoVencimento(credits, hoje);
  return (
    <section
      aria-labelledby="para-usar"
      className="border-linha bg-superficie flex flex-col gap-1 rounded-lg border p-4 sm:p-5"
    >
      <h2 id="para-usar" className="font-placa text-apagado text-base font-semibold">
        Para usar
      </h2>
      {total.quantos ? (
        <>
          <p className="font-placa text-texto-forte text-5xl font-semibold tabular-nums">
            {formatBRL(total.cents)}
          </p>
          <p className="text-texto-medio">
            Em {vezes(total.quantos, "crédito válido", "créditos válidos")}.
          </p>
          {proximo ? <p className="text-texto-forte font-medium">{proximo}</p> : null}
          {porFornecedor.length > 1 ? (
            <ul className="text-texto-medio mt-2 flex flex-col gap-1">
              {porFornecedor.map((b) => (
                <li key={b.label} className="flex justify-between gap-3">
                  <span>{b.label}</span>
                  <span className="tabular-nums">{formatBRL(b.cents)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="text-texto-medio">Nenhum crédito com saldo.</p>
      )}
    </section>
  );
}

async function Credits() {
  const user = await getCurrentUser();
  const [credits, usos] = await Promise.all([listCredits(user.id), listCreditUses(user.id)]);
  const vouchers = await vouchersPendentes(user.id, credits).catch(async (e) => {
    // Os créditos continuam na tela; a falha fica no registro.
    await registrarFalha("creditos:vouchers", e);
    return [];
  });
  const hoje = utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10);
  return (
    <>
      <ParaUsar credits={credits} hoje={hoje} />
      <VouchersDoEmail vouchers={vouchers} />
      <section aria-labelledby="registros" className="flex flex-col gap-2">
        <SectionTitle id="registros">Registros</SectionTitle>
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
