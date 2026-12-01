import Link from "next/link";
import { monitorLongWeekendAction } from "@/app/(app)/app/monitor/actions";
import { SectionTitle } from "@/components/ui";
import type { LongWeekendItem } from "@/lib/holidays/context";
import { bridgeSuggestion, describeLongWeekend, longWeekendDays } from "@/lib/prices/rule";

const acao =
  "text-apagado hover:text-texto-forte inline-flex min-h-11 shrink-0 items-center text-sm whitespace-nowrap";

/** "Próximos feriadões" (Calendário), uma linha cada, com o atalho do monitor à direita. */
export function LongWeekends({ items }: { items: LongWeekendItem[] }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="feriadoes">
      <SectionTitle id="feriadoes">Próximos feriadões</SectionTitle>
      {items.length ? (
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          {items.map(({ lw, monitors }) => {
            const ponte = bridgeSuggestion(lw);
            return (
              <li key={lw.start} className="flex items-center justify-between gap-3 py-2">
                <span className="flex flex-col">
                  <span className="text-texto-forte">{describeLongWeekend(lw)}</span>
                  <span className="text-apagado text-sm">
                    {longWeekendDays(lw)} dias · {lw.names.join(", ")}
                  </span>
                  {ponte ? <span className="text-texto-medio text-sm">{ponte}</span> : null}
                </span>
                {monitors.length ? (
                  <Link href={`/app/monitor/${monitors[0].id}`} className={acao}>
                    <span className="text-sucesso mr-1" aria-hidden>
                      ✓
                    </span>
                    Monitorando <span aria-hidden>&nbsp;›</span>
                  </Link>
                ) : (
                  <form action={monitorLongWeekendAction}>
                    <input type="hidden" name="start" value={lw.start} />
                    <button type="submit" className={`${acao} underline underline-offset-4`}>
                      Monitorar este feriadão
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-apagado text-sm">Nenhum feriadão nas próximas 8 semanas.</p>
      )}
      <p className="text-apagado text-sm">
        O monitor cria ida (SP → RJ na véspera à noite ou no 1º dia de manhã) e volta (RJ → SP no
        último dia à tarde ou no dia seguinte cedo), com as janelas da ponte aérea.
      </p>
    </section>
  );
}
