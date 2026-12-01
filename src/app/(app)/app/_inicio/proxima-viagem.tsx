import Link from "next/link";
import type { ReactNode } from "react";
import { button } from "@/components/ui";
import { airportTimeZone, findAirport } from "@/lib/airports";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { checkinRule, checkinState } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { quandoSai } from "@/lib/trips/pendencias";
import { formatInZone, utcToLocal } from "@/lib/trips/time";
import { toggleCheckinAction } from "../passagens/actions";
import { CopiarLocalizador } from "./copiar-localizador";

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "04:30", ou "sábado 04:30" quando chega em outro dia. */
function chegada(f: FlightRow): string | null {
  if (!f.arrives_at) return null;
  const sai = utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);
  const chega = utcToLocal(f.arrives_at, airportTimeZone(f.destination) ?? DEFAULT_TZ);
  const dia = new Date(`${chega.slice(0, 10)}T12:00:00Z`).getUTCDay();
  return chega.slice(0, 10) === sai.slice(0, 10)
    ? chega.slice(11, 16)
    : `${SEMANA[dia]} ${chega.slice(11, 16)}`;
}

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

function Estado({ icone, children }: { icone: "ok" | "relogio"; children: ReactNode }) {
  return (
    <p className="text-texto-medio flex items-center gap-2 text-sm">
      <svg
        viewBox="0 0 24 24"
        className={`h-4 w-4 shrink-0 ${icone === "ok" ? "text-sucesso" : "text-apagado"}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {icone === "ok" ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <path d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
        )}
      </svg>
      <span>{children}</span>
    </p>
  );
}

/** Botão discreto que marca ou desmarca o check-in feito. */
function MarcarCheckin({ id, feito, children }: { id: string; feito: boolean; children: string }) {
  return (
    <form action={toggleCheckinAction}>
      <input type="hidden" name="flight_id" value={id} />
      <input type="hidden" name="done" value={String(feito)} />
      <button
        type="submit"
        className="text-apagado hover:text-texto-forte min-h-11 text-sm underline underline-offset-4"
      >
        {children}
      </button>
    </form>
  );
}

function Checkin({ f, tz, now }: { f: FlightRow; tz: string; now: string }) {
  const st = checkinState(f, now);
  if (st.state === "none") return <Estado icone="relogio">Sem check-in</Estado>;
  if (st.state === "closed") return <Estado icone="relogio">Check-in encerrado</Estado>;
  if (st.state === "not_open")
    return <Estado icone="relogio">Check-in abre {formatInZone(st.opensAt, tz, now)}</Estado>;
  if (st.state === "done")
    return (
      <div className="flex flex-wrap items-center gap-x-3">
        <Estado icone="ok">Check-in feito</Estado>
        <MarcarCheckin id={f.id} feito={false}>
          Desfazer
        </MarcarCheckin>
      </div>
    );
  const url = checkinRule(f.airline).url;
  return (
    <>
      <Estado icone="ok">Check-in aberto até {formatInZone(st.closesAt, tz, now)}</Estado>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className={button.sinal}>
          Fazer check-in na {airlineName(f.airline)}
        </a>
      ) : null}
      <MarcarCheckin id={f.id} feito>
        Já fiz o check-in
      </MarcarCheckin>
    </>
  );
}
