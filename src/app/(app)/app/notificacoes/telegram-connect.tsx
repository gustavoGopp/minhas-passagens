"use client";
import { useActionState } from "react";
import { button } from "@/components/ui";
import { telegramLinkAction, type LinkState } from "./actions";

export function TelegramConnect() {
  const [state, action, pending] = useActionState<LinkState>(telegramLinkAction, {});
  return (
    <div className="flex flex-col items-start gap-2">
      {state.url ? (
        <>
          <a href={state.url} target="_blank" rel="noreferrer" className={button.secondary}>
            Abrir o Telegram e tocar em Iniciar
          </a>
          <p className="text-apagado text-sm">
            O link vale por 15 minutos. Depois de tocar em Iniciar, recarregue esta página.
          </p>
        </>
      ) : (
        <form action={action}>
          <button disabled={pending} className={`${button.secondary} disabled:opacity-60`}>
            {pending ? "Gerando link…" : "Conectar Telegram"}
          </button>
        </form>
      )}
      {state.error ? (
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}
