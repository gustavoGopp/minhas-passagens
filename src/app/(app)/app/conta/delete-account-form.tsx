"use client";
import { useActionState } from "react";
import { clearOfflineData } from "@/components/offline-sync";
import { button } from "@/components/ui";
import { deleteAccountAction, type DeleteAccountState } from "./actions";

/** Pede para digitar APAGAR; o servidor confere de novo antes de apagar. */
export function DeleteAccountForm() {
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(
    deleteAccountAction,
    {},
  );
  return (
    <form action={action} onSubmit={() => clearOfflineData()} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Digite APAGAR para confirmar
        <input
          name="confirmacao"
          autoComplete="off"
          className="border-linha-forte bg-superficie text-texto-forte min-h-11 w-full rounded-lg border px-3 py-2 text-base sm:max-w-xs"
          required
        />
      </label>
      {state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`${button.danger} self-start disabled:opacity-60`}
      >
        {pending ? "Apagando…" : "Apagar conta"}
      </button>
    </form>
  );
}
