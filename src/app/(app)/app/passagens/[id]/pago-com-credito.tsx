"use client";
import { useActionState, useRef, useState } from "react";
import { semApagar } from "@/components/sem-apagar";
import { AvisoSalvo } from "@/components/aviso-salvo";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, button, SectionTitle, Abridor } from "@/components/ui";
import { desfazerUsoAction, usarCreditoAction, type CreditFormState } from "../../creditos/actions";

export interface OpcaoDeCredito {
  id: string;
  /** "Gol · saldo R$ 500,00". */
  nome: string;
  /** Valor sugerido, já em reais com vírgula ("300,00"). */
  sugerido: string;
}

export interface UsoMostrado {
  id: string;
  /** "Gol". */
  fornecedor: string;
  /** "R$ 500,00". */
  valor: string;
}

const input =
  "min-h-11 w-full rounded-lg border border-linha-forte bg-superficie px-3 text-base text-texto-forte";
const label = "flex flex-col gap-1 text-sm font-medium text-texto-medio";

/**
 * "Paguei com crédito" (issue 124, opção A aprovada pelo dono em 16/12): o que
 * desta passagem foi pago com crédito e o formulário para registrar. Gastos desconta
 * o crédito no mês da compra; o saldo do crédito desce sozinho.
 */
export function PagoComCredito({
  bookingId,
  opcoes,
  usos,
}: {
  bookingId: string;
  opcoes: OpcaoDeCredito[];
  usos: UsoMostrado[];
}) {
  if (!opcoes.length && !usos.length) return null;
  return (
    <section aria-labelledby="pago-com-credito" className="flex flex-col gap-2">
      <SectionTitle id="pago-com-credito">Pago com crédito</SectionTitle>
      {usos.length ? (
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          {usos.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-texto-forte">{u.fornecedor}</span>
              <span className="flex items-center gap-4">
                <span className="font-placa text-texto-forte text-xl font-semibold tabular-nums">
                  {u.valor}
                </span>
                <form action={desfazerUsoAction}>
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="booking_id" value={bookingId} />
                  <PendingButton
                    className={acaoDeLinha}
                    pendingLabel="Desfazendo…"
                    confirm="Desfazer? O valor volta para o saldo do crédito."
                  >
                    Desfazer
                  </PendingButton>
                </form>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {opcoes.length ? <Formulario bookingId={bookingId} opcoes={opcoes} /> : null}
    </section>
  );
}

function Formulario({ bookingId, opcoes }: { bookingId: string; opcoes: OpcaoDeCredito[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [id, setEscolhido] = useState(opcoes[0].id);
  // O crédito gasto até o fim sai da lista: vale o primeiro que sobrou.
  const { id: escolhido, sugerido } = opcoes.find((o) => o.id === id) ?? opcoes[0];
  const [state, action, pending] = useActionState<CreditFormState, FormData>(async (antes, fd) => {
    const r = await usarCreditoAction(antes, fd);
    if (r.ok) {
      form.current?.reset();
      setEscolhido(opcoes[0].id);
    }
    return r;
  }, {});
  return (
    <details className="group">
      <Abridor>Paguei com crédito</Abridor>
      <form ref={form} {...semApagar(action)} className="flex flex-col gap-4 pt-2">
        <input type="hidden" name="booking_id" value={bookingId} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={label}>
            Crédito usado
            <select
              id="credito-usado"
              className={input}
              name="credit_id"
              value={escolhido}
              onChange={(e) => setEscolhido(e.target.value)}
            >
              {opcoes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Valor usado (R$)
            <input
              key={`${escolhido}:${sugerido}`}
              id="valor-usado"
              className={input}
              name="amount"
              inputMode="decimal"
              defaultValue={sugerido}
              required
            />
          </label>
        </div>
        {state.error ? (
          <p role="alert" className="text-erro">
            {state.error}
          </p>
        ) : null}
        {state.ok ? <AvisoSalvo texto="Registrado. O saldo do crédito já desceu." /> : null}
        <button disabled={pending} className={`${button.secondary} self-start disabled:opacity-60`}>
          {pending ? "Salvando…" : "Registrar"}
        </button>
      </form>
    </details>
  );
}
