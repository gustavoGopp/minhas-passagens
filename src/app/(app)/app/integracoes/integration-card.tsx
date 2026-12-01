"use client";
import { useActionState } from "react";
import { PendingButton } from "@/components/pending-button";
import type { IntegrationPublic, Provider } from "@/lib/integrations/repo";
import { removeApiKeyAction, saveApiKeyAction, type IntegrationFormState } from "./actions";

export function IntegrationCard({
  provider,
  info,
  current,
}: {
  provider: Provider;
  info: { name: string; purpose: string; help: string; url: string };
  current: IntegrationPublic | null;
}) {
  const [state, action, pending] = useActionState<IntegrationFormState, FormData>(
    saveApiKeyAction,
    {},
  );
  const status = current
    ? current.status === "active"
      ? { label: `Ativa ${current.key_hint}`, cls: "text-sucesso" }
      : { label: `Precisa validar ${current.key_hint}`, cls: "text-alerta" }
    : { label: "Não configurada", cls: "text-apagado" };

  return (
    <article className="border-linha bg-superficie flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{info.name}</h2>
          <p className="text-apagado text-sm">{info.purpose}</p>
        </div>
        <span className={`text-xs font-medium whitespace-nowrap ${status.cls}`}>
          {status.label}
        </span>
      </div>
      <p className="text-apagado text-xs leading-5">
        {info.help}{" "}
        <a
          className="underline underline-offset-2"
          href={info.url}
          target="_blank"
          rel="noreferrer"
        >
          Abrir site
        </a>
      </p>
      <form action={action} className="flex flex-col gap-2 sm:flex-row">
        <input type="hidden" name="provider" value={provider} />
        <input
          name="api_key"
          type="password"
          autoComplete="off"
          placeholder={current ? "Colar nova chave para substituir" : "Colar chave de API"}
          className="border-linha-forte bg-superficie flex-1 rounded-lg border px-3 py-2 text-sm"
          required
        />
        <button
          type="submit"
          disabled={pending}
          className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {pending ? "Validando…" : "Salvar"}
        </button>
      </form>
      {state.provider === provider && state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {state.provider === provider && state.ok ? (
        <p className="text-sucesso text-sm">
          {provider === "resend"
            ? "Chave salva. Mandamos um e-mail de teste e ligamos os avisos por e-mail."
            : "Chave salva."}
        </p>
      ) : null}
      {current ? (
        <form action={removeApiKeyAction}>
          <input type="hidden" name="provider" value={provider} />
          <PendingButton
            className="text-apagado text-xs underline underline-offset-2"
            pendingLabel="Removendo…"
            confirm="Remover esta chave? O que depende dela para de funcionar até você cadastrar outra."
          >
            Remover chave
          </PendingButton>
        </form>
      ) : null}
    </article>
  );
}
