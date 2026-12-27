import Link from "next/link";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import type { LinhaDoMonitor } from "@/lib/prices/lista";
import type { Opiniao } from "@/lib/prices/opiniao";
import { ESTADO, Icone } from "./icone";

/** Uma busca de preço fora da rotina: o que ela olha, como está e o preço grande. */
export function LinhaDeMonitor({
  id,
  linha,
  opiniao,
}: {
  id: string;
  linha: LinhaDoMonitor;
  opiniao: Opiniao | null;
}) {
  const e = ESTADO[linha.estado.tipo];
  return (
    <li>
      <Link
        href={`/app/trecho/${id}`}
        className="hover:bg-fundo-sutil -mx-2 flex min-h-14 items-center justify-between gap-3 rounded-xl px-2 py-3"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
            {linha.titulo}
          </span>{" "}
          <span className="flex items-center gap-1.5 text-sm">
            <Icone desenho={e.desenho} className={e.icone} />
            <span className="text-texto-medio">
              <span className={e.palavra}>{linha.estado.palavra}</span>
              {linha.estado.resto ? ` ${linha.estado.resto}` : null}
            </span>
          </span>{" "}
          {linha.apoio ? <span className="text-apagado text-sm">{linha.apoio}</span> : null}{" "}
          {opiniao ? <OpiniaoDoPreco opiniao={opiniao} /> : null}
        </span>{" "}
        {linha.preco ? (
          <span className="font-placa text-texto-forte shrink-0 text-2xl leading-none font-bold tabular-nums">
            {linha.preco}
          </span>
        ) : null}
      </Link>
    </li>
  );
}
