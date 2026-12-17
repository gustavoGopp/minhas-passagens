import { SectionTitle } from "@/components/ui";
import { SIGNAL_LABEL, situacaoDoAviso, type Signal } from "@/lib/prices/alerts";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";

export interface Aviso {
  id: string;
  flight_date: string;
  departs_local: string;
  price_cents: number;
  signals: Signal[];
  sent_at: string | null;
  channels: string[];
  last_error: string | null;
}

/** Os últimos avisos de preço deste monitor, em linhas. */
export function Avisos({ avisos }: { avisos: Aviso[] }) {
  return (
    <section aria-labelledby="avisos" className="flex flex-col gap-2">
      <SectionTitle id="avisos">Avisos</SectionTitle>
      {avisos.length ? (
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          {avisos.map((a) => (
            <li key={a.id} className="flex items-start justify-between gap-3 py-3">
              <span className="flex flex-col gap-0.5">
                <span className="text-texto-forte">
                  {diaEHora(a.flight_date, a.departs_local.slice(11, 16))}
                </span>
                <span className="text-apagado text-sm">
                  {a.signals.map((s) => SIGNAL_LABEL[s]).join(", ")}
                </span>
              </span>
              <span className="flex flex-col items-end">
                <span className="text-texto-forte tabular-nums">{reaisCurtos(a.price_cents)}</span>
                <span className="text-apagado text-sm">{situacaoDoAviso(a)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-apagado text-sm">Nenhum aviso ainda.</p>
      )}
    </section>
  );
}
