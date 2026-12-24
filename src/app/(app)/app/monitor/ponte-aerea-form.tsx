"use client";
import { useActionState } from "react";
import { semApagar } from "@/components/sem-apagar";
import { button } from "@/components/ui";
import { input, rotulo } from "./_formulario/campos";
import { createPonteAereaAction, type MonitorFormState } from "./actions";

export function PonteAereaForm() {
  const [state, action, pending] = useActionState<MonitorFormState, FormData>(
    createPonteAereaAction,
    {},
  );
  return (
    <form {...semApagar(action)} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <label className={rotulo}>
          Alvo por trecho (R$)
          <input className={input} name="target" inputMode="decimal" defaultValue="250" required />
        </label>
        <label className={rotulo}>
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
      <button disabled={pending} className={`${button.secondary} self-start disabled:opacity-60`}>
        {pending ? "Criando…" : "Criar ponte aérea semanal"}
      </button>
    </form>
  );
}
