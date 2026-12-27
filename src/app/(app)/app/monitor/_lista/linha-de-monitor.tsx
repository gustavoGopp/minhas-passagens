import Link from "next/link";
import { MiniHistorico } from "@/components/mini-historico";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import type { LinhaDoMonitor } from "@/lib/prices/lista";
import type { Opiniao } from "@/lib/prices/opiniao";
import { ESTADO, Icone } from "./icone";

/** Um monitor na lista: nome e preço grande, a situação, o histórico em miniatura e o apoio. */
export function LinhaDeMonitor({
  id,
  linha,
  historico,
  alvo,
  opiniao,
}: {
  id: string;
  linha: LinhaDoMonitor;
  /** O menor preço de cada checagem, do mais antigo para o mais novo. */
  historico: number[];
  alvo: number;
  opiniao: Opiniao | null;
}) {
  const e = ESTADO[linha.estado.tipo];
  return (
    <li>
      <Link
        href={`/app/monitor/${id}`}
        className="hover:bg-fundo-sutil -mx-2 flex flex-col gap-2 rounded-xl px-2 py-4"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
              {linha.titulo}
            </span>{" "}
            <span className="flex items-center gap-1.5">
              <Icone desenho={e.desenho} className={e.icone} />
              <span className="text-texto-medio">
                <span className={e.palavra}>{linha.estado.palavra}</span>
                {linha.estado.resto ? ` ${linha.estado.resto}` : null}
              </span>
            </span>
          </span>{" "}
          {linha.preco ? (
            <span className="font-placa text-texto-forte shrink-0 text-4xl leading-none font-bold tabular-nums">
              {linha.preco}
            </span>
          ) : null}
        </span>
        {linha.preco ? <MiniHistorico cents={historico} alvo={alvo} /> : null}{" "}
        {linha.apoio ? <span className="text-apagado text-sm">{linha.apoio}</span> : null}{" "}
        {opiniao ? <OpiniaoDoPreco opiniao={opiniao} /> : null}
      </Link>
    </li>
  );
}
