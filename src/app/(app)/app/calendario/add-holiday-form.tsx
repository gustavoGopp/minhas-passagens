"use client";
import { useActionState, useRef } from "react";
import { semApagar } from "@/components/sem-apagar";
import { button } from "@/components/ui";
import { addCustomHolidayAction, type AddHolidayState } from "./actions";

const inputClass =
  "min-h-11 rounded-lg border border-linha-forte bg-superficie px-3 py-2 text-base text-texto-forte";

export function AddHolidayForm({ defaultDate }: { defaultDate: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<AddHolidayState, FormData>(async (antes, fd) => {
    const r = await addCustomHolidayAction(antes, fd);
    if (r.ok) form.current?.reset();
    return r;
  }, {});
  return (
    <form ref={form} {...semApagar(action)} className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr]">
        <input
          className={inputClass}
          type="date"
          name="date"
          aria-label="Data do feriado"
          defaultValue={defaultDate}
          required
        />
        <input
          className={inputClass}
          name="name"
          aria-label="Nome do feriado"
          placeholder="Nome (ex.: Aniversário de Niterói)"
          required
        />
      </div>
      <div className="flex gap-2">
        <select
          className={`${inputClass} flex-1`}
          name="kind"
          aria-label="Tipo"
          defaultValue="holiday"
        >
          <option value="holiday">Feriado</option>
          <option value="optional">Ponto facultativo</option>
          <option value="observance">Só uma data</option>
        </select>
        <button
          type="submit"
          disabled={pending}
          className={`${button.secondary} disabled:opacity-60`}
        >
          {pending ? "Salvando…" : "Adicionar"}
        </button>
      </div>
      {state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="text-sucesso text-sm">Feriado adicionado.</p> : null}
    </form>
  );
}
