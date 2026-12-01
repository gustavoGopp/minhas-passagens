import Link from "next/link";
import { airportTimeZone, findAirport } from "@/lib/airports";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { chegada } from "@/lib/trips/passagem";
import { quandoSai } from "@/lib/trips/pendencias";
import { utcToLocal } from "@/lib/trips/time";
import { Checkin } from "@/components/checkin";
import { CopiarLocalizador } from "@/components/copiar-localizador";

/**
 * O próximo voo (ou ônibus), no alto do Início: a hora é o herói. O check-in aberto é
 * o único botão cheio da tela, em amarelo. O nome da região é lido pelos testes C4 e C11.
 */
export function ProximaViagem({
  f,
  localizador,
  empresa,
  now,
  feriado,
}: {
  f: FlightRow;
  localizador: string | null;
  /** Empresa de ônibus (campo "Vendedor" da passagem). */
  empresa: string | null;
  now: string;
  /** "Perto de Natal", quando há feriado perto do dia da viagem. */
  feriado: string | null;
}) {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  const onibus = isBus(f.airline);
  const titulo = onibus ? "Próximo ônibus" : "Próximo voo";
  const { quando, falta } = quandoSai(f, now);
  const chega = chegada(f);
  const quem = onibus
    ? [airlineName(f.airline), empresa]
    : [airlineName(f.airline), f.flight_number, findAirport(f.origin)?.name];
  return (
    <section
      aria-label={`${titulo}: ${f.origin} para ${f.destination}`}
      className="border-linha bg-superficie flex flex-col gap-4 rounded-lg border p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-placa text-apagado text-base font-semibold">{titulo}</h2>
        <Link
          href={`/app/passagens/${f.booking_id}`}
          className="text-apagado hover:text-texto-forte inline-flex min-h-11 items-center px-1 text-sm"
        >
          Detalhes <span aria-hidden>›</span>
        </Link>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline gap-4">
            <span className="font-placa text-5xl font-semibold tabular-nums">
              {utcToLocal(f.departs_at, tz).slice(11, 16)}
            </span>
            <span className="font-placa text-2xl font-semibold">
              {f.origin} → {f.destination}
            </span>
          </div>
          <p className={falta ? "text-texto-forte font-semibold" : "text-texto-medio"}>{quando}</p>
          {falta ? <p className="text-apagado text-sm">{falta}</p> : null}
          {onibus ? (
            <dl className="text-texto-medio mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
              <dt className="text-apagado">Embarque</dt>
              <dd>{f.origin_place || f.origin}</dd>
              <dt className="text-apagado">Desembarque</dt>
              <dd>{f.destination_place || f.destination}</dd>
              {chega ? (
                <>
                  <dt className="text-apagado">Chegada</dt>
                  <dd>chega {chega}</dd>
                </>
              ) : null}
            </dl>
          ) : chega ? (
            <p className="text-apagado text-sm">chega {chega}</p>
          ) : null}
          <p className="text-apagado text-sm">{quem.filter(Boolean).join(" · ")}</p>
          {feriado ? <p className="text-texto-medio text-sm">{feriado}</p> : null}
        </div>
        <div className="flex flex-col gap-2 sm:w-60 sm:items-stretch">
          <Checkin f={f} tz={tz} now={now} />
          {localizador ? (
            <p className="text-apagado flex items-center gap-2 text-sm">
              {onibus ? "Reserva" : "Localizador"}
              <b
                id={`localizador-${f.id}`}
                className="font-placa text-texto-forte text-lg font-semibold tracking-[0.12em]"
              >
                {localizador}
              </b>
              <CopiarLocalizador codigo={localizador} alvoId={`localizador-${f.id}`} />
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
