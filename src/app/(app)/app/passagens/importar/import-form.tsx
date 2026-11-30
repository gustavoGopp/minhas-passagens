"use client";
import { useActionState } from "react";
import { importCandidatesAction, type ImportState } from "./actions";

export interface CandidateView {
  id: string;
  kind: "new" | "update" | "duplicate" | "cancel";
  title: string;
  detail: string;
  receivedOn: string;
  gmailUrl: string | null;
  /** Ano suspeito (voo antes do e-mail ou quase um ano depois). */
  warning: string | null;
}

const KIND: Record<CandidateView["kind"], string> = {
  new: "Nova",
  update: "Remarcação",
  cancel: "Cancelamento",
  duplicate: "Já cadastrada",
};

/** Revisão em lote: novas, remarcações e cancelamentos já vêm marcadas; duplicadas, não. */
export function ImportForm({ items }: { items: CandidateView[] }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(
    importCandidatesAction,
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <ul className="divide-linha border-linha bg-superficie flex flex-col divide-y rounded-xl border">
        {items.map((c) => (
          <li key={c.id} className="flex items-start gap-3 px-4 py-3">
            <input
              id={`c-${c.id}`}
              type="checkbox"
              name="candidate"
              value={c.id}
              defaultChecked={c.kind !== "duplicate"}
              className="mt-1"
            />
            <label htmlFor={`c-${c.id}`} className="flex flex-1 flex-col gap-0.5 text-sm">
              <span className="font-medium">{c.title}</span>
              <span className="text-apagado text-xs">{c.detail}</span>
              <span className="text-apagado text-xs">
                <span className="font-medium">{KIND[c.kind]}</span> · e-mail de {c.receivedOn}
              </span>
              {c.warning ? (
                <span className="text-alerta-forte text-xs font-medium">⚠ {c.warning}</span>
              ) : null}
            </label>
            {c.gmailUrl ? (
              <a
                className="text-xs underline underline-offset-2"
                href={c.gmailUrl}
                target="_blank"
                rel="noreferrer"
              >
                Abrir no Gmail
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      {state.errors?.length ? (
        <div role="alert" className="text-erro text-sm">
          Não deu para importar: {state.errors.join("; ")}. Cadastre essas à mão em + Nova.
        </div>
      ) : null}
      {state.imported != null ? (
        <p role="status" className="text-sucesso text-sm">
          {state.imported} nova(s), {state.updated} remarcação(ões) e {state.cancelled}{" "}
          cancelamento(s) importados.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="bg-marca hover:bg-brand-strong text-sobre-marca self-start rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Importando…" : "Importar marcadas"}
      </button>
    </form>
  );
}
