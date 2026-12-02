"use client";
import { useActionState } from "react";
import { button } from "@/components/ui";
import { sendTestAction, type TestState } from "./actions";

export function TestButton() {
  const [state, action, pending] = useActionState<TestState>(sendTestAction, {});
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <button disabled={pending} className={`${button.secondary} disabled:opacity-60`}>
        {pending ? "Enviando…" : "Enviar aviso de teste"}
      </button>
      {state.result ? (
        <p role="status" className="text-texto-medio">
          {state.result}
        </p>
      ) : null}
    </form>
  );
}
