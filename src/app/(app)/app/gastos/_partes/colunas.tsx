import { nomeDoMes } from "@/lib/trips/gastos";
import { formatBRL } from "@/lib/trips/summary";

const semCentavos = (cents: number) => Math.round(cents / 100).toLocaleString("pt-BR");

/**
 * Os meses de `mesesDoGrafico` em colunas: a altura é o gasto líquido. Só o
 * maior e o último levam o número em cima; os outros estão em "Ver mês a mês" e na dica.
 */
export function Colunas({ meses }: { meses: { month: string; netCents: number }[] }) {
  const maior = Math.max(...meses.map((m) => m.netCents));
  const doMaior = meses.findLastIndex((m) => m.netCents === maior);
  return (
    <ol className="flex h-44 items-stretch gap-1.5 sm:gap-3">
      {meses.map((m, i) => {
        const ultimo = i === meses.length - 1;
        return (
          <li
            key={m.month}
            title={`${nomeDoMes(m.month)}: ${formatBRL(m.netCents)}`}
            className="flex max-w-16 min-w-0 flex-1 flex-col items-center gap-1"
          >
            <span className="sr-only">
              {nomeDoMes(m.month)}: {formatBRL(m.netCents)}
            </span>
            <span aria-hidden className="flex w-full flex-1 flex-col items-center justify-end">
              <span
                className={`font-placa text-xs whitespace-nowrap tabular-nums sm:text-sm ${ultimo ? "text-texto-forte font-bold" : "text-apagado font-medium"}`}
              >
                {ultimo || i === doMaior ? semCentavos(m.netCents) : null}
              </span>
              <span
                data-coluna
                className={`w-full rounded-t-md ${ultimo ? "bg-ceu" : "bg-ceu-medio"}`}
                style={{ height: `${Math.max(1, (Math.max(0, m.netCents) / maior) * 85)}%` }}
              />
            </span>
            <span
              aria-hidden
              className={`text-xs sm:text-sm ${ultimo ? "text-texto-forte font-semibold" : "text-apagado"}`}
            >
              {nomeDoMes(m.month).slice(0, 3).toLowerCase()}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
