"use client";
import { useActionState } from "react";
import { checkNowAction, type MonitorFormState } from "../actions";

export function CheckNowButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<MonitorFormState, FormData>(checkNowAction, {});
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      <button
        disabled={pending}
        className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Verificando…" : "Verificar agora"}
      </button>
      {state.error ? (
        <p role="alert" className="text-erro max-w-xs text-xs">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="text-sucesso max-w-xs text-xs">{state.message}</p> : null}
    </form>
  );
}
