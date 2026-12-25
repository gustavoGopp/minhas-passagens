import Link from "next/link";
import type { ReactNode } from "react";
import { Janela } from "@/components/ceu";
import { airportTimeZone } from "@/lib/airports";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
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
 * Uma viagem numa linha: a janela com o céu da saída, "Rio → São Paulo", o dia com os
 * códigos dos aeroportos (e a companhia, quando pedida) e a hora grande à direita. A nota,
 * embaixo, só aparece quando muda o que a pessoa faz: ônibus (os pontos), compra repetida,
 * cancelada. A linha inteira abre a passagem. `compacta` é a viagem que já passou: sem
 * janela, numa linha só.
 */
export function LinhaDeViagem({
  f,
  companhia = false,
  compacta = false,
  nota,
}: {
  f: FlightRow;
  companhia?: boolean;
  compacta?: boolean;
  nota?: ReactNode;
}) {
  const { semana, data, hora } = partesDaPartida(f);
  const pontos = isBus(f.airline)
    ? [f.origin_place, f.destination_place].filter(Boolean).join(" → ")
    : "";
  const embaixo =
    pontos || nota ? (
      <span className="text-apagado flex flex-col text-sm">
        {pontos ? <span>{pontos}</span> : null}
        {nota}
      </span>
    ) : null;
  const codigos = `${f.origin} → ${f.destination}`;
  if (compacta)
    return (
      <Link
        href={`/app/passagens/${f.booking_id}`}
        className="hover:bg-fundo-sutil -mx-2 grid min-h-11 grid-cols-[4.25rem_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-lg px-2 py-2"
      >
        <span className="text-apagado text-sm whitespace-nowrap">
          {semana} {data}
        </span>{" "}
        <span className="flex flex-col">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-placa text-texto-forte font-semibold">{codigos}</span>{" "}
            {companhia ? (
              <span className="text-apagado text-sm">{airlineName(f.airline)}</span>
            ) : null}
          </span>
          {embaixo}
        </span>{" "}
        <span className="font-placa text-texto-medio font-medium tabular-nums">{hora}</span>
      </Link>
    );
  return (
    <Link
      href={`/app/passagens/${f.booking_id}`}
      className="hover:bg-fundo-sutil -mx-2 grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-xl px-2 py-3"
    >
      <Janela origem={f.origin} hora={hora} />
      <span className="flex min-w-0 flex-col">
        <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
          {cidadeCurta(f.origin)} → {cidadeCurta(f.destination)}
        </span>{" "}
        <span className="text-apagado flex flex-wrap gap-x-2 text-sm">
          <span className="text-texto-medio font-medium whitespace-nowrap">
            {semana} {data}
          </span>{" "}
          <span className="whitespace-nowrap">{codigos}</span>{" "}
          {companhia ? <span>{airlineName(f.airline)}</span> : null}
        </span>
        {embaixo}
      </span>{" "}
      <span className="font-placa text-texto-forte text-3xl font-bold tabular-nums">{hora}</span>
    </Link>
  );
}
