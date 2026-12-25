import Link from "next/link";
import { bloco, lista, acaoDeLinha, SectionTitle, acaoDeResposta } from "@/components/ui";
import type { LinhaPendencia } from "@/lib/trips/pendencias";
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
 * "Precisa de você": uma linha por assunto, a ação discreta à direita. Quando não há
 * nada, diz isso em duas palavras. A lista vem de `pendencias` (src/lib/trips). No
 * Início, até 3 linhas e `verTodos` leva à tela com todas (/app/avisos), que passa
 * `titulo={false}` porque o título da página já diz o nome.
 */
export function PrecisaDeVoce({
  linhas,
  verTodos = null,
  titulo = true,
}: {
  linhas: LinhaPendencia[];
  verTodos?: string | null;
  titulo?: boolean;
}) {
  return (
    <section aria-labelledby={titulo ? "precisa" : undefined} className="flex flex-col gap-2">
      {titulo ? <SectionTitle id="precisa">Precisa de você</SectionTitle> : null}
      {linhas.length ? (
        <ul className={lista}>
          {linhas.map((l) => (
            <li key={l.key} className="flex flex-col">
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
              {l.outroMeio ? <OutroMeio {...l.outroMeio} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {verTodos ? (
        <Link href="/app/avisos" className={`${acaoDeLinha} self-start`}>
          {verTodos} <span aria-hidden>›</span>
        </Link>
      ) : null}
      {linhas.length ? null : <p className={`${bloco} text-texto-forte`}>Nada agora.</p>}
    </section>
  );
}

function OutroMeio({ qual, flightId, rotulo }: NonNullable<LinhaPendencia["outroMeio"]>) {
  return (
    <form
      action={qual === "trecho" ? ignoreMissingLegAction : ignoreMissingReturnAction}
      className="-mt-2 pl-12"
    >
      <input type="hidden" name="flight_id" value={flightId} />
      <button type="submit" className={acaoDeResposta}>
        {rotulo}
      </button>
    </form>
  );
}
