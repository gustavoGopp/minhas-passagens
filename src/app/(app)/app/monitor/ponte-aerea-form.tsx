"use client";
import { useActionState } from "react";
import { createPonteAereaAction, type MonitorFormState } from "./actions";

const input =
  "w-full rounded-lg border border-linha-forte bg-superficie px-3 py-2 text-base sm:text-sm";

export function PonteAereaForm() {
  const [state, action, pending] = useActionState<MonitorFormState, FormData>(
    createPonteAereaAction,
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Alvo por trecho (R$)
          <input className={input} name="target" inputMode="decimal" defaultValue="250" required />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Margem (R$)
          <input className={input} name="margin" inputMode="decimal" defaultValue="50" />
        </label>
      </div>
      {state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="text-sucesso text-sm">{state.message}</p> : null}
      <button
        disabled={pending}
        className="border-linha-forte rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Criando…" : "Criar ponte aérea semanal"}
      </button>
    </form>
  );
}
