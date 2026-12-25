import { acaoDeLinha } from "@/components/ui";
import Link from "next/link";
import { nomeDoDia } from "@/lib/calendar/dia";
import type { HolidayEvent } from "@/lib/holidays";
import { Janela } from "@/components/ceu";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { airportTimeZone } from "@/lib/airports";
import { numeroDoVoo } from "@/lib/trips/visual";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import type { LinhaPendencia } from "@/lib/trips/pendencias";
import { utcToLocal } from "@/lib/trips/time";
import { hideHolidayAction, removeOverrideAction } from "../actions";
import { AddHolidayForm } from "../add-holiday-form";
import { hrefMes } from "./caminhos";
import { Sinal } from "./grade";

const TIPO: Record<HolidayEvent["kind"], string> = {
  holiday: "feriado",
  optional: "ponto facultativo",
  observance: "data",
};

/** "feriado nacional", "ponto facultativo estadual SP", "data sua". */
export function tipoDoFeriado(e: HolidayEvent): string {
  const tipo = TIPO[e.kind];
  if (e.onde) return `${tipo} ${e.source === "br_state" ? "estadual" : "municipal"}, ${e.onde}`;
  switch (e.source) {
    case "br_national":
      return `${tipo} nacional`;
    case "br_state":
      return `${tipo} ${e.region.replace("BR-", "estadual ")}`;
    case "br_city":
      return `${tipo} municipal`;
    case "jewish":
      return `${tipo} judaic${e.kind === "observance" ? "a" : "o"}${e.region === "JEWISH-IL" ? " (Israel)" : ""}`;
    case "christian":
      return `${tipo} crist${e.kind === "observance" ? "ã" : "ão"}`;
    case "custom":
      return e.kind === "observance" ? "data sua" : `${tipo} seu`;
  }
}

function Feriado({ e, customId }: { e: HolidayEvent; customId?: string }) {
  return (
    <li className="flex items-center justify-between gap-3 py-1">
      <span className="flex items-start gap-2">
        <Sinal qual="feriado" className="mt-1" />
        <span className="flex flex-col">
          <span className="text-texto-forte">{e.name}</span>
          <span className="text-apagado text-sm">
            {tipoDoFeriado(e)}
            {e.startsAtSunset ? " · começa ao pôr do sol da véspera" : ""}
            {e.fast ? " · jejum" : ""}
          </span>
        </span>
      </span>
      <form action={customId ? removeOverrideAction : hideHolidayAction}>
        {customId ? (
          <input type="hidden" name="id" value={customId} />
        ) : (
          <>
            <input type="hidden" name="date" value={e.date} />
            <input type="hidden" name="key" value={e.key} />
          </>
        )}
        <button className={acaoDeLinha} type="submit">
          {customId ? "Remover" : "Ocultar"}
        </button>
      </form>
    </li>
  );
}

function Viagem({ f, perto }: { f: FlightRow; perto: string | null }) {
  const hora = (iso: string, iata: string) =>
    utcToLocal(iso, airportTimeZone(iata) ?? DEFAULT_TZ).slice(11, 16);
  const sai = hora(f.departs_at, f.origin);
  const onibus = isBus(f.airline);
  const quem = onibus
    ? [f.origin_place, f.destination_place].filter(Boolean).join(" → ")
    : [airlineName(f.airline), numeroDoVoo(f.flight_number, f.airline)].filter(Boolean).join(" ");
  return (
    <li className="flex items-center gap-3.5 py-2">
      <Janela origem={f.origin} hora={sai} className="h-16 w-12 rounded-2xl" />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-placa text-4xl leading-none font-bold tabular-nums">{sai}</span>{" "}
          <span className="font-placa text-lg font-semibold">
            {cidadeCurta(f.origin)} → {cidadeCurta(f.destination)}
          </span>
        </p>
        <p className="text-apagado text-sm">
          {f.origin} → {f.destination}
          {f.arrives_at ? `, chega ${hora(f.arrives_at, f.destination)}` : ""}
        </p>
        <p className="text-apagado text-sm">
          {onibus ? `Ônibus${quem ? `, ${quem}` : ""}` : quem}
          {perto ? <span className="text-texto-medio block">{perto}</span> : null}
        </p>
        <Link href={`/app/passagens/${f.booking_id}`} className={`${acaoDeLinha} self-start`}>
          Ver passagem <span aria-hidden>›</span>
        </Link>
      </div>
    </li>
  );
}

/**
 * O dia aberto (`?dia=`): o que há nele e o que dá para fazer a partir dele. No
 * celular, uma folha presa acima do menu, sem escurecer o resto; no computador, um
 * bloco ao lado da agenda. Fechar e trocar de dia são links: o voltar do navegador
 * também fecha.
 */
export function PainelDoDia({
  dia,
  viagens,
  feriados,
  idsSeus,
  problema,
  perto,
  podeMonitorar,
}: {
  dia: string;
  viagens: FlightRow[];
  feriados: HolidayEvent[];
  idsSeus: Map<string, string>;
  problema: LinhaPendencia | undefined;
  perto: (f: FlightRow) => string | null;
  podeMonitorar: boolean;
}) {
  const vazio = !viagens.length && !feriados.length && !problema;
  return (
    <section
      aria-labelledby="dia-titulo"
      className="border-linha bg-superficie fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-t-3xl border-t px-4 pt-4 pb-6 lg:static lg:max-h-none lg:rounded-2xl lg:border-0 lg:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <h2
          id="dia-titulo"
          tabIndex={-1}
          autoFocus
          className="font-placa text-xl font-bold focus:outline-none"
        >
          {nomeDoDia(dia)}
        </h2>
        <Link
          href={hrefMes(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)))}
          scroll={false}
          aria-label="Fechar o dia"
          className="text-apagado hover:text-texto-forte -mt-2 -mr-2 inline-flex min-h-11 min-w-11 items-center justify-center"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </Link>
      </div>
      {feriados.length ? (
        <ul className="flex flex-col">
          {feriados.map((e) => (
            <Feriado
              key={`${e.key}-${e.date}`}
              e={e}
              customId={idsSeus.get(`${e.date}|${e.name}`)}
            />
          ))}
        </ul>
      ) : null}
      {problema ? (
        <Link
          href={problema.href}
          className="text-erro flex min-h-11 items-center gap-2 font-semibold"
        >
          <Sinal qual="problema" />
          {problema.texto}
          <span className="text-apagado ml-auto text-sm font-normal">
            {problema.acao} <span aria-hidden>›</span>
          </span>
        </Link>
      ) : null}
      {viagens.length ? (
        <ul className="divide-linha flex flex-col divide-y">
          {viagens.map((f) => (
            <Viagem key={f.id} f={f} perto={perto(f)} />
          ))}
        </ul>
      ) : null}
      {vazio ? <p className="text-apagado">Nada marcado neste dia.</p> : null}
      <ul className="divide-linha border-linha flex flex-col divide-y border-t">
        <li>
          <Link
            href={`/app/passagens/nova?data=${dia}`}
            className="text-texto-forte hover:bg-fundo-sutil -mx-2 flex min-h-12 items-center gap-3 rounded-lg px-2"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            Adicionar passagem nesta data
          </Link>
        </li>
        {podeMonitorar ? (
          <li>
            <Link
              href={`/app/monitor/novo?data=${dia}`}
              className="text-texto-forte hover:bg-fundo-sutil -mx-2 flex min-h-12 items-center gap-3 rounded-lg px-2"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M4 5v14h16M8 14l3-4 3 2.5 5-6.5" />
              </svg>
              Monitorar preço nesta data
            </Link>
          </li>
        ) : null}
        <li>
          <AdicionarFeriado data={dia} />
        </li>
      </ul>
    </section>
  );
}

/** "Adicionar feriado ou data", recolhido até a pessoa abrir. */
export function AdicionarFeriado({ data }: { data: string }) {
  return (
    <details className="group">
      <summary className="text-texto-forte hover:bg-fundo-sutil -mx-2 flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg px-2">
        <Sinal qual="feriado" className="h-5 w-5" />
        Adicionar feriado ou data
      </summary>
      <div className="pb-3">
        <AddHolidayForm defaultDate={data} />
      </div>
    </details>
  );
}
