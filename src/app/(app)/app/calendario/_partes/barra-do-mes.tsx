import Link from "next/link";
import { Abridor, button } from "@/components/ui";
import { MONTH_NAMES } from "@/lib/calendar/grid";
import { hrefMes, passo } from "./caminhos";

const campo =
  "border-linha-forte bg-superficie text-texto-forte min-h-11 rounded-lg border px-2 text-base";

function Seta({ ano, mes, delta }: { ano: number; mes: number; delta: -1 | 1 }) {
  const alvo = passo(ano, mes, delta);
  return (
    <Link
      href={hrefMes(alvo.ano, alvo.mes)}
      aria-label={`${delta < 0 ? "Mês anterior" : "Próximo mês"}: ${MONTH_NAMES[alvo.mes - 1].toLowerCase()} de ${alvo.ano}`}
      className="text-texto-forte hover:bg-fundo-sutil inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d={delta < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </Link>
  );
}

/**
 * Uma só navegação de mês: o título, as setas e um salto direto para mês e ano (um
 * formulário comum, que funciona sem JavaScript).
 */
export function BarraDoMes({ ano, mes }: { ano: number; mes: number }) {
  const anos = Array.from({ length: 5 }, (_, i) => ano - 2 + i);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="mes-titulo" className="font-placa text-2xl font-bold">
          {MONTH_NAMES[mes - 1]} de {ano}
        </h2>
        <div className="flex items-center">
          <Seta ano={ano} mes={mes} delta={-1} />
          <Seta ano={ano} mes={mes} delta={1} />
        </div>
      </div>
      <details className="group -mt-2">
        <Abridor>Ir para outro mês</Abridor>
        <form method="get" action="/app/viagens" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="ver" value="mes" />
          <label className="sr-only" htmlFor="salto-mes">
            Mês
          </label>
          <select id="salto-mes" name="mes" defaultValue={mes} className={campo}>
            {MONTH_NAMES.map((nome, i) => (
              <option key={nome} value={i + 1}>
                {nome}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="salto-ano">
            Ano
          </label>
          <select id="salto-ano" name="ano" defaultValue={ano} className={campo}>
            {anos.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button type="submit" className={`${button.secondary} min-w-11`}>
            Ir
          </button>
        </form>
      </details>
    </div>
  );
}
