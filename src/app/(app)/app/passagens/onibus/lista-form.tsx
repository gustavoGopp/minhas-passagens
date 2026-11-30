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
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-base sm:text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>
      {state.erros?.length ? (
        <div role="alert" className="flex flex-col gap-1 text-sm text-red-700 dark:text-red-300">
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
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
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
        className="bg-brand hover:bg-brand-strong dark:bg-brand-dark rounded-xl px-4 py-3 text-sm font-medium text-white disabled:opacity-60 dark:text-zinc-950"
      >
        {pending ? "Gravando…" : "Gravar passagens"}
      </button>
    </form>
  );
}
