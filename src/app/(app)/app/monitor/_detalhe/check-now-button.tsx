"use client";
import { useActionState } from "react";
import { button } from "@/components/ui";
import { checkNowAction, type MonitorFormState } from "../actions";

/** `datas`: na rotina, os dias do trecho, que o Google olha na hora. */
export function CheckNowButton({ id, datas = [] }: { id: string; datas?: string[] }) {
  const [state, action, pending] = useActionState<MonitorFormState, FormData>(checkNowAction, {});
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      {datas.map((d) => (
        <input key={d} type="hidden" name="data" value={d} />
      ))}
      <button disabled={pending} className={`${button.secondary} disabled:opacity-60`}>
        {pending ? "Verificando…" : "Verificar agora"}
      </button>
      {state.error ? (
        <p role="alert" className="text-erro max-w-xs text-sm">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="text-texto-medio max-w-xs text-sm">{state.message}</p> : null}
    </form>
  );
}
