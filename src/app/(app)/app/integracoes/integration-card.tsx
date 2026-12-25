"use client";
import { useActionState } from "react";
import { PendingButton } from "@/components/pending-button";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { acaoDeLinha, button, campo, Estado, rotulo } from "@/components/ui";
import type { IntegrationPublic, Provider } from "@/lib/integrations/repo";
import { situacaoDaChave } from "@/lib/integrations/situacao";
import { removeApiKeyAction, saveApiKeyAction, type IntegrationFormState } from "./actions";

const ICONE_DE: Record<Provider, string> = {
  anthropic: ICONE.ia,
  resend: ICONE.email,
  travelpayouts: ICONE.passagens,
  serpapi: ICONE.passagens,
};

/**
 * Uma chave em Integrações: o nome, para que serve e a situação em
 * palavra. "Cadastrar chave" (ou "Trocar chave") fica recolhido; "Remover chave"
 * é discreto e pergunta antes (cenário C13).
 */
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
  const s = situacaoDaChave(current);
  const doProvedor = state.provider === provider;
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 gap-y-1 py-3">
      <Redondo>
        <Icone d={ICONE_DE[provider]} className="text-ceu" />
      </Redondo>
      <div className="flex min-w-0 flex-col">
        <span className="text-texto-forte font-semibold">{info.name}</span>
        <span className="text-apagado text-sm">{info.purpose}</span>
        <Estado tom={s.tom}>{s.palavra}</Estado>
      </div>
      <div className="col-start-2 flex flex-wrap items-start gap-x-5">
        <details className="group w-full sm:w-auto">
          <summary className={`${acaoDeLinha} list-none`}>
            {current ? "Trocar chave" : "Cadastrar chave"} <span aria-hidden>›</span>
          </summary>
          <div className="flex flex-col gap-3 pb-2">
            <p className="text-texto-medio text-sm">{info.help}</p>
            <a className={acaoDeLinha} href={info.url} target="_blank" rel="noreferrer">
              Abrir o site <span aria-hidden>›</span>
            </a>
            <form action={action} className="flex flex-col gap-3">
              <input type="hidden" name="provider" value={provider} />
              <label className={rotulo}>
                Chave: {info.name}
                <input
                  name="api_key"
                  type="password"
                  autoComplete="off"
                  placeholder="Cole a chave aqui"
                  className={campo}
                  required
                />
              </label>
              <button
                type="submit"
                disabled={pending}
                className={`${button.secondary} self-start disabled:opacity-60`}
              >
                {pending ? "Validando…" : "Salvar chave"}
              </button>
            </form>
          </div>
        </details>
        {current ? (
          <form action={removeApiKeyAction}>
            <input type="hidden" name="provider" value={provider} />
            <PendingButton
              className={acaoDeLinha}
              pendingLabel="Removendo…"
              confirm="Remover esta chave? O que depende dela para de funcionar até você cadastrar outra."
            >
              Remover chave
            </PendingButton>
          </form>
        ) : null}
      </div>
      {doProvedor && state.error ? (
        <p role="alert" className="text-erro col-start-2">
          {state.error}
        </p>
      ) : null}
      {doProvedor && state.ok ? (
        <p role="status" className="text-sucesso col-start-2">
          {provider === "resend"
            ? "Chave salva. Mandamos um e-mail de teste e ligamos os avisos por e-mail."
            : "Chave salva."}
        </p>
      ) : null}
    </li>
  );
}
