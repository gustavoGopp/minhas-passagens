"use client";
import Link from "next/link";
import { useActionState } from "react";
import { colarOnibusAction, type ColarState } from "../actions";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function ListaDeOnibusForm() {
  const [state, action, pending] = useActionState<ColarState, FormData>(colarOnibusAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Passagens de ônibus (uma por linha)
        <textarea
          name="lista"
          rows={10}
          required
          className="border-linha-forte bg-superficie rounded-lg border px-3 py-2 font-mono text-base sm:text-sm"
        />
      </label>
      {state.erros?.length ? (
        <div role="alert" className="text-erro flex flex-col gap-1 text-sm">
          <p className="font-medium">Nada foi gravado. Corrija e cole de novo:</p>
          <ul className="list-disc pl-5">
            {state.erros.map((e) => (
              <li key={`${e.linha}:${e.mensagem}`}>
                {e.linha ? `Linha ${e.linha}: ` : ""}
                {e.mensagem}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {state.gravadas != null ? (
        <p role="status" className="text-sm text-green-800 dark:text-green-300">
          {plural(state.gravadas, "passagem gravada", "passagens gravadas")}
          {state.jaExistiam
            ? `; ${plural(state.jaExistiam, "já estava cadastrada", "já estavam cadastradas")}`
            : ""}
          .{" "}
          <Link className="underline underline-offset-4" href="/app">
            Ver passagens
          </Link>
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="bg-marca hover:bg-brand-strong text-sobre-marca rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Gravando…" : "Gravar passagens"}
      </button>
    </form>
  );
}
