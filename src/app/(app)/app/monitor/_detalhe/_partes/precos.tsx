import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import { lista, button, SectionTitle } from "@/components/ui";
import { diaEHora, notasDoPreco } from "@/lib/prices/detalhe";
import { normalizeAirline } from "@/lib/prices/filter";
import { reaisCurtos } from "@/lib/prices/lista";
import type { Opiniao } from "@/lib/prices/opiniao";
import type { ObservationView } from "@/lib/prices/repo";
import { airlineName } from "@/lib/trips/airlines";

export interface PrecoDoDia {
  o: ObservationView;
  url: string;
  /** A tela que confere o preço de agora; null sem o número do voo ou com conexão. */
  comprar: string | null;
  onibus: boolean;
}

const voo = (o: ObservationView) => diaEHora(o.flight_date, o.departs_local.slice(11, 16));

/** O voo mais barato da última checagem: o bloco principal, com o único botão cheio. */
export function MaisBarato({ p, opiniao }: { p: PrecoDoDia; opiniao: Opiniao | null }) {
  return (
    <div className="bg-superficie flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
      <div className="flex flex-col">
        <span className="text-apagado text-sm">Mais barato</span>
        <span className="text-texto-forte">
          {voo(p.o)}, {airlineName(normalizeAirline(p.o.airline))}
        </span>
        <span className="font-placa text-texto-forte text-2xl font-semibold tabular-nums">
          {reaisCurtos(p.o.price_cents)}
        </span>
        {opiniao ? <OpiniaoDoPreco opiniao={opiniao} comBase /> : null}
      </div>
      <a href={p.url} target="_blank" rel="noopener noreferrer" className={button.primary}>
        Ver onde comprar <span aria-hidden="true">↗</span>
        <span className="sr-only"> (abre em nova aba)</span>
      </a>
    </div>
  );
}

/** Um preço por data, em linhas; a linha inteira abre a compra numa aba nova. */
export function PrecosPorData({ precos, alvo }: { precos: PrecoDoDia[]; alvo: number }) {
  return (
    <section aria-labelledby="por-data" className="flex flex-col gap-2">
      <SectionTitle id="por-data">Preço por data</SectionTitle>
      <ul className={lista}>
        {precos.map(({ o, url, onibus }) => {
          const noAlvo = o.price_cents <= alvo;
          const notas = notasDoPreco({ feriadoPerto: o.near_holiday, onibus, noAlvo });
          const numero = o.flight_number?.split(" ")[1];
          return (
            <li key={o.flight_date}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:bg-fundo-sutil -mx-2 flex min-h-12 items-start justify-between gap-3 rounded-lg px-2 py-3"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-texto-forte">{voo(o)}</span>
                  <span className="text-apagado text-sm">
                    {airlineName(normalizeAirline(o.airline))}
                    {numero ? ` ${numero}` : ""}
                    {o.transfers ? ` · ${o.transfers} conexão` : ""}
                  </span>
                  {notas.map((n) => (
                    <span key={n} className="text-texto-medio text-sm">
                      {n}
                    </span>
                  ))}
                </span>
                <span className="flex shrink-0 flex-col items-end">
                  <span
                    className={`font-placa text-texto-forte text-lg tabular-nums ${noAlvo ? "font-bold" : "font-medium"}`}
                  >
                    {reaisCurtos(o.price_cents)}
                  </span>
                  <span className="text-apagado text-sm">
                    Comprar <span aria-hidden="true">↗</span>
                    <span className="sr-only"> (abre em nova aba)</span>
                  </span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
