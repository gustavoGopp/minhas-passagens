import Link from "next/link";
import type { LinhaDoMonitor } from "@/lib/prices/lista";
import { ESTADO, Icone } from "./icone";

/** Um monitor na lista: nome, situação com ícone e palavra, apoio; o preço grande à direita. */
export function LinhaDeMonitor({ id, linha }: { id: string; linha: LinhaDoMonitor }) {
  const e = ESTADO[linha.estado.tipo];
  return (
    <li>
      <Link
        href={`/app/monitor/${id}`}
        className="hover:bg-fundo-sutil flex min-h-12 items-start justify-between gap-3 py-3"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-texto-forte font-semibold">{linha.titulo}</span>
          <span className="flex items-center gap-1.5">
            <Icone desenho={e.desenho} className={e.icone} />
            <span className="text-texto-medio">
              <span className={e.palavra}>{linha.estado.palavra}</span>
              {linha.estado.resto ? ` ${linha.estado.resto}` : null}
            </span>
          </span>
          {linha.apoio ? <span className="text-apagado text-sm">{linha.apoio}</span> : null}
        </span>
        {linha.preco ? (
          <span className="font-placa text-texto-forte shrink-0 text-2xl font-semibold tabular-nums">
            {linha.preco}
          </span>
        ) : null}
      </Link>
    </li>
  );
}
