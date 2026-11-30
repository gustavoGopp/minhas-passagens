"use client";
import { useActionState } from "react";
import { sendTestAction, type TestState } from "./actions";

export function TestButton() {
  const [state, action, pending] = useActionState<TestState>(sendTestAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <button
        disabled={pending}
        className="border-linha-forte self-start rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
      >
        {pending ? "Enviando…" : "Enviar aviso de teste"}
      </button>
      {state.result ? <p className="text-apagado text-sm">{state.result}</p> : null}
    </form>
  );
}
