import type { LinhaDoMonitor } from "@/lib/prices/lista";
import { ESTADO, Icone } from "../../_lista/icone";

/** Situação do monitor, a mesma peça da lista: ícone, palavra e o preço grande ao lado. */
export function Situacao({ linha }: { linha: LinhaDoMonitor }) {
  const e = ESTADO[linha.estado.tipo];
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="flex items-center gap-1.5">
          <Icone desenho={e.desenho} className={e.icone} />
          <span className="text-texto-medio">
            <span className={e.palavra}>{linha.estado.palavra}</span>
            {linha.estado.resto ? ` ${linha.estado.resto}` : null}
          </span>
        </p>
        {linha.apoio ? <p className="text-apagado text-sm">{linha.apoio}</p> : null}
      </div>
      {linha.preco ? (
        <p className="font-placa text-texto-forte shrink-0 text-5xl leading-none font-bold tabular-nums">
          {linha.preco}
        </p>
      ) : null}
    </div>
  );
}
