"use client";
import { useActionState, type ReactNode } from "react";
import { Situacao } from "@/components/icone-de-situacao";
import { PendingButton } from "@/components/pending-button";
import { button } from "@/components/ui";
import type { IntegrationPublic, Provider } from "@/lib/integrations/repo";
import { situacaoDaChave } from "@/lib/integrations/situacao";
import { removeApiKeyAction, saveApiKeyAction, type IntegrationFormState } from "./actions";

/**
 * Uma chave em linha: para que serve, a situação com ícone e palavra e, recolhido,
 * o campo para colar a chave com o passo a passo. "Remover chave" fica à vista
 * quando há chave, discreto, e pergunta antes (C13).
 */
export function IntegrationCard({
  provider,
  info,
  current,
  children,
}: {
  provider: Provider;
  info: { titulo: string; name: string; purpose: string; help: string; url: string };
  current: IntegrationPublic | null;
  /** Algo a mais embaixo da linha (o gasto da leitura com IA). */
  children?: ReactNode;
}) {
  const [state, action, pending] = useActionState<IntegrationFormState, FormData>(
    saveApiKeyAction,
    {},
  );
  const situacao = situacaoDaChave(current);
  const minha = state.provider === provider;
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-texto-forte font-semibold">{info.titulo}</h3>
        <Situacao {...situacao} />
      </div>
      <p className="text-apagado text-sm">
        {info.name === info.titulo ? "" : `${info.name} · `}
        {info.purpose}
      </p>
      {children}
      <div className="flex flex-wrap items-start gap-x-6">
        <details className="group min-w-0 flex-1" open={minha && Boolean(state.error)}>
          <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
            <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
              ›
            </span>
            {current ? "Trocar a chave" : "Colar a chave"}
          </summary>
          <form action={action} className="flex flex-col gap-3 pt-1 pb-2">
            <input type="hidden" name="provider" value={provider} />
            <label className="flex flex-col gap-1 text-sm font-medium">
              Chave
              <input
                name="api_key"
                type="password"
                autoComplete="off"
                className="border-linha-forte bg-superficie text-texto-forte min-h-11 w-full rounded-lg border px-3 py-2 text-base"
                required
              />
            </label>
            <p className="text-apagado text-sm">
              {info.help}{" "}
              <a
                className="text-texto-medio inline-flex min-h-11 items-center underline underline-offset-4"
                href={info.url}
                target="_blank"
                rel="noreferrer"
              >
                Abrir o site <span aria-hidden>&nbsp;↗</span>
                <span className="sr-only"> (abre em nova aba)</span>
              </a>
            </p>
            <button
              type="submit"
              disabled={pending}
              className={`${button.secondary} self-start disabled:opacity-60`}
            >
              {pending ? "Conferindo…" : "Salvar"}
            </button>
          </form>
        </details>
        {current ? (
          <form action={removeApiKeyAction}>
            <input type="hidden" name="provider" value={provider} />
            <PendingButton
              className="text-apagado hover:text-texto-forte min-h-11 min-w-11 text-sm underline underline-offset-4"
              pendingLabel="Removendo…"
              confirm="Remover esta chave? O que depende dela para de funcionar até você cadastrar outra."
            >
              Remover chave
            </PendingButton>
          </form>
        ) : null}
      </div>
      {minha && state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {minha && state.ok ? (
        <p role="status" className="text-texto-medio text-sm">
          {provider === "resend"
            ? "Chave salva. O app mandou um e-mail de teste e ligou os avisos por e-mail."
            : "Chave salva."}
        </p>
      ) : null}
    </li>
  );
}
