"use client";
import { useActionState } from "react";
import { telegramLinkAction, type LinkState } from "./actions";

export function TelegramConnect() {
  const [state, action, pending] = useActionState<LinkState>(telegramLinkAction, {});
  return (
    <div className="flex flex-col gap-2">
      {state.url ? (
        <a
          href={state.url}
          target="_blank"
          rel="noreferrer"
          className="self-start rounded-lg bg-sky-600 px-3 py-2 text-sm font-medium text-white"
        >
          Abrir o Telegram e tocar em Iniciar
        </a>
      ) : (
        <form action={action}>
          <button
            disabled={pending}
            className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-3 py-2 text-sm disabled:opacity-60"
          >
            {pending ? "Gerando link…" : "Conectar Telegram"}
          </button>
        </form>
      )}
      {state.url ? (
        <p className="text-apagado text-xs">
          O link vale por 15 minutos. Depois de tocar em Iniciar, recarregue esta página.
        </p>
      ) : null}
      {state.error ? <p className="text-erro text-sm">{state.error}</p> : null}
    </div>
  );
}
