import Link from "next/link";
import type { ReactNode } from "react";
import { Ceu } from "@/components/ceu";
import { Checkin } from "@/components/checkin";
import { CopiarLocalizador } from "@/components/copiar-localizador";
import { acaoDeLinha } from "@/components/ui";
import { airportTimeZone, findAirport } from "@/lib/airports";
import { ceuDe } from "@/lib/dia-do-voo/ceu";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { chegada } from "@/lib/trips/passagem";
import { quandoSai } from "@/lib/trips/pendencias";
import { utcToLocal } from "@/lib/trips/time";
import { numeroDoVoo } from "@/lib/trips/visual";

/**
 * O próximo voo (ou ônibus), no alto do Início: o céu da saída, a hora como herói e as
 * cidades por extenso. É a mesma linguagem da tela do dia do voo, em bloco. O check-in
 * aberto é o único botão cheio da tela, em amarelo. O nome da região é lido pelos testes
 * C4 e C11.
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
  feriado: ReactNode;
}) {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  const onibus = isBus(f.airline);
  const titulo = onibus ? "Próximo ônibus" : "Próximo voo";
  const { quando, falta } = quandoSai(f, now);
  const hora = utcToLocal(f.departs_at, tz).slice(11, 16);
  const chega = chegada(f);
  const quem = onibus
    ? [empresa]
    : [
        chega ? `chega ${chega}` : null,
        [airlineName(f.airline), numeroDoVoo(f.flight_number, f.airline)].filter(Boolean).join(" "),
        findAirport(f.origin)?.name,
      ];
  return (
    <section
      aria-label={`${titulo}: ${f.origin} para ${f.destination}`}
      className="bg-superficie overflow-hidden rounded-3xl"
    >
      <Ceu ceu={ceuDe(f.origin, hora)} className="h-36 sm:h-44 lg:h-52" />
      <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="flex min-w-0 flex-col">
          <h2 className="text-texto-forte text-lg font-semibold">
            <span className="sr-only">{titulo}: </span>
            {quando}
            {falta ? (
              <span className="text-apagado font-normal">
                {", "}
                {falta.charAt(0).toLowerCase() + falta.slice(1)}
              </span>
            ) : null}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4">
            <span className="font-placa -ml-0.5 text-7xl leading-none font-bold tracking-tight tabular-nums">
              {hora}
            </span>
            <span className="flex flex-col">
              <span className="font-placa text-2xl leading-tight font-semibold">
                {cidadeCurta(f.origin)} → {cidadeCurta(f.destination)}
              </span>
              <span className="text-apagado">
                {f.origin} → {f.destination}
              </span>
            </span>
          </div>
          {onibus ? (
            <dl className="text-texto-medio mt-2 grid grid-cols-[auto_1fr] gap-x-3">
              <dt className="text-apagado">Embarque</dt>
              <dd>{f.origin_place || f.origin}</dd>
              <dt className="text-apagado">Desembarque</dt>
              <dd>
                {[f.destination_place || f.destination, chega ? `chega ${chega}` : null]
                  .filter(Boolean)
                  .join(", ")}
              </dd>
            </dl>
          ) : null}
          {quem.some(Boolean) ? (
            <p className="text-texto-medio mt-1.5">{quem.filter(Boolean).join(" · ")}</p>
          ) : null}
          {feriado}
        </div>
        <div className="border-linha flex flex-col gap-2 border-t pt-3 lg:w-72 lg:border-t-0 lg:pt-0">
          <Checkin f={f} tz={tz} now={now} />
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            {localizador ? (
              <p className="flex items-center gap-1.5">
                <span className="sr-only">{onibus ? "Reserva" : "Localizador"} </span>
                <b
                  id={`localizador-${f.id}`}
                  className="font-placa text-texto-forte text-2xl font-semibold tracking-[0.12em]"
                >
                  {localizador}
                </b>
                <CopiarLocalizador codigo={localizador} alvoId={`localizador-${f.id}`} />
              </p>
            ) : null}
            <Link href={`/app/passagens/${f.booking_id}`} className={acaoDeLinha}>
              Detalhes <span aria-hidden>›</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
