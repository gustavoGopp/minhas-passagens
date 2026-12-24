"use client";
import { useActionState, useRef, useState } from "react";
import { AvisoSalvo } from "@/components/aviso-salvo";
import { semApagar } from "@/components/sem-apagar";
import { button } from "@/components/ui";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { addCreditAction, type CreditFormState } from "./actions";

const input =
  "min-h-11 w-full rounded-lg border border-linha-forte bg-superficie px-3 text-base text-texto-forte";
const label = "flex flex-col gap-1 text-sm font-medium text-texto-medio";

/** Dia de hoje em Brasília (o de UTC vira o dia seguinte depois das 21h). */
const hojeEmBrasilia = () => utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10);

/**
 * Registra reembolso em dinheiro ou crédito/voucher, opcionalmente ligado a uma
 * passagem. Em Créditos, "Registrar" é o botão cheio da tela; dentro da passagem,
 * de contorno (`destaque={false}`), porque lá o botão cheio é outro.
 */
export function CreditForm({
  bookingId,
  defaultProvider,
  destaque = true,
}: {
  bookingId?: string;
  defaultProvider?: string;
  destaque?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<"refund" | "credit">("credit");
  const [state, action, pending] = useActionState<CreditFormState, FormData>(async (antes, fd) => {
    const r = await addCreditAction(antes, fd);
    // Registrado: o formulário volta ao começo, para o próximo.
    if (r.ok) {
      form.current?.reset();
      setKind("credit");
    }
    return r;
  }, {});
  return (
    <form ref={form} {...semApagar(action)} className="flex flex-col gap-4">
      <input type="hidden" name="booking_id" value={bookingId ?? ""} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={label}>
          Tipo
          <select
            className={input}
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value === "refund" ? "refund" : "credit")}
          >
            <option value="credit">Crédito ou voucher</option>
            <option value="refund">Reembolso em dinheiro</option>
          </select>
        </label>
        <label className={label}>
          Valor (R$)
          <input className={input} name="amount" inputMode="decimal" placeholder="0,00" required />
        </label>
        <label className={label}>
          {kind === "refund" ? "Recebido em" : "Emitido em"}
          <input
            className={input}
            type="date"
            name="issued_on"
            defaultValue={hojeEmBrasilia()}
            required
          />
        </label>
        {kind === "credit" ? (
          <label className={label}>
            Validade
            <input className={input} type="date" name="expires_on" />
          </label>
        ) : (
          <input type="hidden" name="expires_on" value="" />
        )}
        <label className={`${label} sm:col-span-2`}>
          Companhia ou agência
          <input
            className={input}
            name="provider"
            defaultValue={defaultProvider ?? ""}
            placeholder="Ex.: Azul, 123milhas"
          />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Observações
          <input className={input} name="notes" placeholder="Ex.: código do voucher" />
        </label>
      </div>
      {state.error ? (
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <AvisoSalvo texto="Registrado." /> : null}
      <button
        disabled={pending}
        className={`${destaque ? button.primary : button.secondary} self-start disabled:opacity-60`}
      >
        {pending ? "Salvando…" : "Registrar"}
      </button>
    </form>
  );
}
