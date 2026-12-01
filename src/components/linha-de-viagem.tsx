import Link from "next/link";
import type { ReactNode } from "react";
import { airportTimeZone } from "@/lib/airports";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

const DIA_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "sex", "04/12" e "19:00", no horário local do aeroporto de partida. */
export function partesDaPartida(f: Pick<FlightRow, "origin" | "departs_at">) {
  const local = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
  const dia = new Date(`${local.slice(0, 10)}T12:00:00Z`).getUTCDay();
  return {
    semana: DIA_DA_SEMANA[dia],
    data: `${local.slice(8, 10)}/${local.slice(5, 7)}`,
    hora: local.slice(11, 16),
  };
}

/**
 * Uma viagem numa linha (visual A3): data, hora de saída e rota, com a companhia em
 * tinta de apoio quando pedida. A nota, embaixo, só aparece quando muda o que a pessoa
 * faz: ônibus (os pontos), compra repetida, cancelada. A linha inteira abre a passagem.
 */
export function LinhaDeViagem({
  f,
  companhia = false,
  nota,
}: {
  f: FlightRow;
  companhia?: boolean;
  nota?: ReactNode;
}) {
  const { semana, data, hora } = partesDaPartida(f);
  const pontos = isBus(f.airline)
    ? [f.origin_place, f.destination_place].filter(Boolean).join(" → ")
    : "";
  return (
    <Link
      href={`/app/passagens/${f.booking_id}`}
      className="hover:bg-fundo-sutil grid min-h-12 grid-cols-[4.25rem_3.75rem_minmax(0,1fr)] items-baseline gap-x-3 py-2.5 sm:grid-cols-[5rem_4.5rem_minmax(0,1fr)]"
    >
      <span className="text-apagado text-sm whitespace-nowrap">
        {semana} <b className="font-placa text-texto-forte font-semibold">{data}</b>
      </span>{" "}
      <span className="font-placa text-2xl font-semibold tabular-nums">{hora}</span>{" "}
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-placa text-lg font-semibold">
          {f.origin} → {f.destination}
        </span>{" "}
        {companhia ? <span className="text-apagado text-sm">{airlineName(f.airline)}</span> : null}
      </span>{" "}
      {pontos || nota ? (
        <span className="text-apagado col-start-3 flex flex-col text-sm">
          {pontos ? <span>{pontos}</span> : null}
          {nota}
        </span>
      ) : null}
    </Link>
  );
}
