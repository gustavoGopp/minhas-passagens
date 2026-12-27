import Link from "next/link";
import type { TipoDaBusca } from "@/lib/pessoas/busca";
import type { BuscaNaTela } from "./dados";

export const COR: Record<TipoDaBusca, string> = {
  dentro: "text-sucesso font-semibold",
  acima: "text-texto-medio",
  "sem-preco": "text-texto-medio",
  falhou: "text-erro font-semibold",
  encerrada: "text-texto-medio",
};

/** Uma busca na lista. `nome`: de quem é, quando a lista mistura as pessoas. */
export function LinhaDeBusca({ busca, nome = false }: { busca: BuscaNaTela; nome?: boolean }) {
  const { linha } = busca;
  return (
    <li>
      <Link
        href={`/app/pessoas/${busca.id}`}
        className="hover:bg-fundo-sutil -mx-2 flex min-h-14 items-center justify-between gap-3 rounded-xl px-2 py-3"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
            {nome ? `${busca.para}: ` : null}
            {linha.titulo}
          </span>{" "}
          <span className="text-apagado text-sm">{linha.quando}</span>{" "}
          <span className={`text-sm ${COR[linha.estado.tipo]}`}>{linha.estado.texto}</span>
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
