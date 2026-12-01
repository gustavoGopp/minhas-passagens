import { resumoDasOpcoes } from "@/lib/prices/formulario";
import { FREQUENCY_LABEL } from "@/lib/prices/schedule";
import type { Frequency, PriceProviderId } from "@/lib/prices/types";
import { input, rotulo } from "./campos";
import { monitorDo, type Mudar, type Rascunho } from "./rascunho";

const COMPANHIAS = [
  { code: "AD", name: "Azul" },
  { code: "G3", name: "Gol" },
  { code: "LA", name: "LATAM" },
];
const FONTES: Record<PriceProviderId, string> = {
  travelpayouts: "Travelpayouts (grátis)",
  serpapi: "SerpApi (250 grátis por mês)",
  duffel: "Duffel (cobra por consulta)",
};
const caixa = "text-texto-forte flex min-h-11 items-center gap-2 text-base";

/**
 * O que quase nunca muda (companhias, conexão, duração, frequência, fonte), recolhido
 * em "Mais opções", com o resumo à vista.
 */
export function MaisOpcoes({
  r,
  mudar,
  configuredProviders,
}: {
  r: Rascunho;
  mudar: Mudar;
  configuredProviders: PriceProviderId[];
}) {
  const marcar = (code: string, sim: boolean) =>
    mudar("airlines", sim ? [...r.airlines, code] : r.airlines.filter((x) => x !== code));
  return (
    <details className="group border-linha border-t pt-1">
      <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 py-2 text-sm font-medium">
        <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
          ›
        </span>
        Mais opções
        <span className="text-apagado basis-full pl-4 font-normal">
          {resumoDasOpcoes(monitorDo(r))}
        </span>
      </summary>
      <div className="flex flex-col gap-3 pt-2">
        <fieldset className="flex flex-col">
          <legend className="text-sm font-medium">Companhias (nenhuma marcada = todas)</legend>
          <div className="flex flex-wrap gap-x-6">
            {COMPANHIAS.map((a) => (
              <label key={a.code} className={caixa}>
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={r.airlines.includes(a.code)}
                  onChange={(e) => marcar(a.code, e.target.checked)}
                />
                {a.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={caixa}>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={r.allowConn}
            onChange={(e) => mudar("allowConn", e.target.checked)}
          />
          Aceita voo com conexão
        </label>
        <label className={rotulo}>
          Duração máxima do voo (minutos)
          <input
            type="number"
            min={30}
            className={input}
            value={r.maxDur}
            onChange={(e) => mudar("maxDur", e.target.value)}
            placeholder="sem limite"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={rotulo}>
            Checar
            <select
              className={input}
              value={r.frequency}
              onChange={(e) => mudar("frequency", e.target.value as Frequency)}
            >
              {Object.entries(FREQUENCY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className={rotulo}>
            Fonte de preços
            <select
              className={input}
              value={r.provider}
              onChange={(e) => mudar("provider", e.target.value as PriceProviderId)}
            >
              {(Object.keys(FONTES) as PriceProviderId[]).map((p) => (
                <option key={p} value={p}>
                  {FONTES[p]}
                  {configuredProviders.includes(p) ? "" : ", sem chave"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={caixa}>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={r.active}
            onChange={(e) => mudar("active", e.target.checked)}
          />
          Monitor ligado (desmarque para pausar)
        </label>
      </div>
    </details>
  );
}
