"use client";
import { useActionState, useRef } from "react";
import Link from "next/link";
import { semApagar } from "@/components/sem-apagar";
import { acaoDeLinha, button, rotulo } from "@/components/ui";
import { colarOnibusAction, type ColarState } from "../actions";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function ListaDeOnibusForm() {
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<ColarState, FormData>(async (antes, fd) => {
    const r = await colarOnibusAction(antes, fd);
    // Só limpa o que foi gravado: com erro, a lista fica para a pessoa corrigir.
    if (r.gravadas != null) form.current?.reset();
    return r;
  }, {});
  return (
    <form ref={form} {...semApagar(action)} className="flex flex-col gap-3">
      <label className={rotulo}>
        Passagens de ônibus (uma por linha)
        <textarea
          name="lista"
          rows={10}
          required
          className="border-linha-forte bg-superficie text-texto-forte rounded-lg border px-3 py-2 text-base"
        />
      </label>
      {state.erros?.length ? (
        <div role="alert" className="text-erro flex flex-col gap-1">
          <p className="font-medium">Nada foi gravado. Corrija a lista e grave de novo:</p>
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
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
      {state.gravadas != null ? (
        <div className="flex flex-col items-start">
          <p role="status" className="text-sucesso">
            {plural(state.gravadas, "passagem gravada", "passagens gravadas")}
            {state.jaExistiam
              ? `; ${plural(state.jaExistiam, "já estava cadastrada", "já estavam cadastradas")}`
              : ""}
            .
          </p>
          <Link className={acaoDeLinha} href="/app/passagens">
            Ver passagens <span aria-hidden>›</span>
          </Link>
        </div>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`${button.primary} self-start disabled:opacity-60`}
      >
        {pending ? "Gravando…" : "Gravar passagens"}
      </button>
    </form>
  );
}
