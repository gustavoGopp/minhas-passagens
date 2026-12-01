import { useId } from "react";
import { nearThreshold } from "@/lib/prices/alerts";
import { formatBRL } from "@/lib/trips/summary";
import { input, rotulo } from "./campos";
import { monitorDo, type Mudar, type Rascunho } from "./rascunho";

/** Preço-alvo e margem, com o "perto do alvo" dito em reais. */
export function Preco({ r, mudar }: { r: Rascunho; mudar: Mudar }) {
  const id = useId();
  const m = monitorDo(r);
  const perto = m.target_cents > 0 ? nearThreshold(m) : null;
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-2 gap-3">
        <label className={rotulo}>
          Preço-alvo (R$)
          <input
            className={input}
            inputMode="decimal"
            value={r.target}
            onChange={(e) => mudar("target", e.target.value)}
            required
          />
        </label>
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-sm font-medium">
            Margem acima do alvo
          </label>
          <div className="flex gap-2">
            <input
              id={id}
              className={`${input} min-w-0`}
              inputMode="decimal"
              value={r.margin}
              onChange={(e) => mudar("margin", e.target.value)}
            />
            <select
              className={`${input.replace("w-full", "w-20")} shrink-0`}
              value={r.marginMode}
              aria-label="Unidade da margem"
              onChange={(e) => mudar("marginMode", e.target.value as "brl" | "pct")}
            >
              <option value="brl">R$</option>
              <option value="pct">%</option>
            </select>
          </div>
        </div>
      </div>
      {perto != null && perto > m.target_cents ? (
        <p className="text-apagado text-sm">
          Avisa no alvo e também &quot;perto do alvo&quot;, até {formatBRL(perto)}.
        </p>
      ) : null}
    </div>
  );
}
