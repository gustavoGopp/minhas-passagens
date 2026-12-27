import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Icone, Redondo } from "@/components/icones";
import { Esperando } from "@/components/ui";
import { VirPara } from "./vir-para";

/** Uma linha de Ajustes: a linha inteira é o toque, com 64 px de altura. */
export const linha =
  "hover:bg-fundo-sutil -mx-2 grid min-h-16 w-[calc(100%+1rem)] rounded-lg px-2 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 text-left";

/** Ícone, nome e como está agora (`estado`, que chega depois sem segurar a tela). */
export function Conteudo({
  icone,
  nome,
  estado,
}: {
  icone: string;
  nome: string;
  estado?: ReactNode;
}) {
  return (
    <>
      <Redondo>
        <Icone d={icone} className="text-ceu" />
      </Redondo>
      <span className="flex min-w-0 flex-col">
        <span className="text-texto-forte font-medium">{nome}</span>{" "}
        {estado ? (
          <span className="text-sm break-words">
            <Suspense fallback={<span aria-hidden>&nbsp;</span>}>{estado}</Suspense>
          </span>
        ) : null}
      </span>
    </>
  );
}

/**
 * Um ajuste que abre na própria tela. O endereço diz qual está aberto (`?ver=`), e só ele é
 * lido no banco; tocar de novo fecha.
 */
export function LinhaQueAbre({
  id,
  aberta,
  children,
  ...conteudo
}: {
  id: string;
  aberta: boolean;
  icone: string;
  nome: string;
  estado?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li id={`ajuste-${id}`} className="scroll-mt-4">
      <h2>
        <Link
          href={aberta ? "/app/ajustes" : `/app/ajustes?ver=${id}`}
          scroll={false}
          aria-expanded={aberta}
          className={linha}
        >
          <Conteudo {...conteudo} />
          <span aria-hidden className={`font-placa text-ceu text-xl ${aberta ? "rotate-90" : ""}`}>
            ›
          </span>
        </Link>
      </h2>
      {aberta ? (
        <div className="border-linha flex flex-col gap-6 border-t py-4">
          <VirPara id={`ajuste-${id}`} />
          <Suspense fallback={<Esperando />}>{children}</Suspense>
        </div>
      ) : null}
    </li>
  );
}
