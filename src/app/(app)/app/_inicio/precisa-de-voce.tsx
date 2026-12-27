import Link from "next/link";
import { Abridor, acaoDeResposta, lista, SectionTitle } from "@/components/ui";
import { noInicio, type LinhaPendencia } from "@/lib/trips/pendencias";
import { ignoreMissingLegAction, ignoreMissingReturnAction } from "../passagens/actions";

const ICONE: Record<LinhaPendencia["tipo"], { d: string; cor: string; leitor: string }> = {
  problema: {
    d: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
    cor: "bg-erro-fundo text-erro",
    leitor: "Problema: ",
  },
  prazo: {
    d: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    cor: "bg-ceu-fundo text-ceu",
    leitor: "Prazo: ",
  },
  boa: { d: "M5 12.5l4.5 4.5L19 7.5", cor: "bg-ceu-fundo text-sucesso", leitor: "Boa notícia: " },
  completar: {
    d: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
    cor: "bg-ceu-fundo text-ceu",
    leitor: "Para completar: ",
  },
};

/**
 * "Precisa de você": uma linha por assunto, a ação discreta à direita. Até 3 à vista, o
 * resto atrás de um toque. Sem nada, não aparece. A lista vem de `pendencias` (src/lib/trips).
 */
export function PrecisaDeVoce({ linhas }: { linhas: LinhaPendencia[] }) {
  if (!linhas.length) return null;
  const { aVista, outras } = noInicio(linhas);
  return (
    <section aria-labelledby="precisa" className="flex flex-col gap-2">
      <SectionTitle id="precisa">Precisa de você</SectionTitle>
      <ul className={lista}>
        {aVista.map((l) => (
          <Linha key={l.key} l={l} />
        ))}
      </ul>
      {outras.length ? (
        <details className="group">
          <Abridor>
            {outras.length === 1 ? "Ver o outro aviso" : `Ver os outros ${outras.length} avisos`}
          </Abridor>
          <ul className={`${lista} mt-1`}>
            {outras.map((l) => (
              <Linha key={l.key} l={l} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function Linha({ l }: { l: LinhaPendencia }) {
  return (
    <li className="flex flex-col">
      <Link
        href={l.href}
        className="hover:bg-fundo-sutil -mx-2 grid min-h-12 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-2.5"
      >
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-full ${ICONE[l.tipo].cor}`}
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
            <path d={ICONE[l.tipo].d} />
          </svg>
        </span>
        <span className="text-texto-forte">
          <span className="sr-only">{ICONE[l.tipo].leitor}</span>
          {l.texto}
        </span>{" "}
        <span
          className={`font-placa whitespace-nowrap ${
            l.tipo === "boa" ? "text-sucesso font-semibold" : "text-ceu font-medium"
          }`}
        >
          {l.acao} <span aria-hidden>›</span>
        </span>
      </Link>
      {l.ajuda ? (
        <Link href={l.ajuda} className={`${acaoDeResposta} -mt-2 ml-12 self-start`}>
          Ver pedido pronto
        </Link>
      ) : null}
      {l.outroMeio ? <OutroMeio {...l.outroMeio} className="-mt-2 pl-12" /> : null}
    </li>
  );
}

/** "Cheguei por outro meio": a resposta que dispensa a passagem que falta. */
export function OutroMeio({
  qual,
  flightId,
  rotulo,
  className,
}: NonNullable<LinhaPendencia["outroMeio"]> & { className?: string }) {
  return (
    <form
      action={qual === "trecho" ? ignoreMissingLegAction : ignoreMissingReturnAction}
      className={className}
    >
      <input type="hidden" name="flight_id" value={flightId} />
      <button type="submit" className={acaoDeResposta}>
        {rotulo}
      </button>
    </form>
  );
}
