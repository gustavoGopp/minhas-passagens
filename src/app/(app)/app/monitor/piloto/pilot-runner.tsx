"use client";
import { useActionState } from "react";
import { button, campo, Estado, rotulo, SectionTitle } from "@/components/ui";
import { formatBRL } from "@/lib/trips/summary";
import { runPilotAction, type PilotState } from "../actions";

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "—");

export function PilotRunner() {
  const [state, action, pending] = useActionState<PilotState, FormData>(runPilotAction, {});
  const r = state.report;
  return (
    <section aria-labelledby="travelpayouts" className="flex flex-col gap-4">
      <SectionTitle id="travelpayouts">Teste manual do Travelpayouts</SectionTitle>
      <form action={action} className="flex items-end gap-3">
        <label className={rotulo}>
          Semanas
          <input
            name="weeks"
            type="number"
            min={1}
            max={12}
            defaultValue={8}
            className={`${campo} w-24`}
          />
        </label>
        <button disabled={pending} className={`${button.primary} disabled:opacity-60`}>
          {pending ? "Consultando…" : "Rodar piloto"}
        </button>
      </form>
      {state.error ? (
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
      {r ? (
        <>
          <div className="flex flex-col gap-1">
            <Estado tom={r.ok ? "ok" : "confira"}>
              {r.ok ? "Cobertura suficiente" : "Cobertura insuficiente"}
            </Estado>
            <p className="text-texto-medio">
              {Math.round(r.coverage * 100)}% das datas com preço no mercado “{r.bestMarket}” (
              {Math.round(r.coverageInWindow * 100)}% dentro das janelas de horário).
            </p>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-apagado text-left">
                <th className="py-1 font-medium">Trecho</th>
                <th className="py-1 font-medium">Mercado</th>
                <th className="py-1 text-right font-medium">Com preço</th>
                <th className="py-1 text-right font-medium">Na janela</th>
                <th className="py-1 text-right font-medium">Menor</th>
              </tr>
            </thead>
            <tbody>
              {r.legs.map((l) => (
                <tr key={`${l.route}-${l.market}`} className="border-linha border-t">
                  <td className="py-2">{l.route}</td>
                  <td className="py-2">{l.market}</td>
                  <td className="py-2 text-right tabular-nums">
                    {l.withData}/{l.targets} ({pct(l.withData, l.targets)})
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {l.inWindow}/{l.targets} ({pct(l.inWindow, l.targets)})
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {l.minPriceCents != null ? formatBRL(l.minPriceCents) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-apagado text-sm">
            {r.legs
              .map(
                (l) =>
                  `${l.route} ${l.market}: companhias ${l.airlines.join(", ") || "nenhuma"}${
                    l.otherAirportOnly ? `, ${l.otherAirportOnly} datas só em outro aeroporto` : ""
                  }${l.failed ? `, ${l.failed} falhas` : ""}`,
              )
              .join(" · ")}
          </p>
        </>
      ) : null}
    </section>
  );
}
