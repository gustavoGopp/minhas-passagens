import type { ReactNode } from "react";
import { toggleCheckinAction } from "@/app/(app)/app/passagens/actions";
import { button } from "@/components/ui";
import { airlineName } from "@/lib/trips/airlines";
import { checkinRule, checkinState } from "@/lib/trips/checkin";
import type { FlightRow } from "@/lib/trips/draft";
import { formatInZone } from "@/lib/trips/time";

/**
 * Check-in de um trecho (visual A3), no Início e na tela da passagem. Aberto: o único
 * botão cheio da tela, em amarelo, e "Já fiz o check-in" discreto. Feito: "Desfazer".
 * Ônibus: "Sem check-in", sem botão.
 */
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

export function Checkin({
  f,
  tz,
  now,
  de = "",
}: {
  f: FlightRow;
  tz: string;
  now: string;
  /** "da ida": "Check-in da ida aberto…". */
  de?: string;
}) {
  const nome = de ? `Check-in ${de}` : "Check-in";
  const st = checkinState(f, now);
  if (st.state === "none") return <Estado icone="relogio">Sem check-in</Estado>;
  if (st.state === "closed") return <Estado icone="relogio">{nome} encerrado</Estado>;
  if (st.state === "not_open")
    return (
      <Estado icone="relogio">
        {nome} abre {formatInZone(st.opensAt, tz, now)}
      </Estado>
    );
  if (st.state === "done")
    return (
      <div className="flex flex-wrap items-center gap-x-3">
        <Estado icone="ok">{nome} feito</Estado>
        <MarcarCheckin id={f.id} feito={false}>
          Desfazer
        </MarcarCheckin>
      </div>
    );
  const url = checkinRule(f.airline).url;
  return (
    <>
      <Estado icone="ok">
        {nome} aberto até {formatInZone(st.closesAt, tz, now)}
      </Estado>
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
