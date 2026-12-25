import Link from "next/link";
import { lista } from "@/components/ui";
import { Suspense, type ReactNode } from "react";
import { Icone, Redondo } from "@/components/icones";

/** Classe de uma linha de Mais: a linha inteira é o toque, com 48 px de altura ou mais. */
export const linha =
  "hover:bg-fundo-sutil -mx-2 grid min-h-12 w-[calc(100%+1rem)] rounded-lg px-2 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3 text-left";

/**
 * Ícone, nome, dica (só quando o nome sozinho não diz o que tem dentro), como está agora
 * (`estado`, que chega depois sem segurar a tela) e a setinha.
 */
export function Conteudo({
  icone,
  nome,
  dica,
  estado,
}: {
  icone: string;
  nome: string;
  dica?: string;
  estado?: ReactNode;
}) {
  return (
    <>
      <Redondo>
        <Icone d={icone} className="text-ceu" />
      </Redondo>
      <span className="flex flex-col">
        <span className="text-texto-forte font-medium">{nome}</span>{" "}
        {dica ? <span className="text-apagado text-sm">{dica}</span> : null}
        {estado ? (
          <span className="text-sm">
            <Suspense fallback={<span aria-hidden>&nbsp;</span>}>{estado}</Suspense>
          </span>
        ) : null}
      </span>
      <span aria-hidden className="text-apagado">
        ›
      </span>
    </>
  );
}

/** Um grupo de Mais: título e as linhas, com um fio entre elas. */
export function Grupo({
  id,
  titulo,
  children,
}: {
  id: string;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="font-placa text-texto-forte text-xl font-bold">
        {titulo}
      </h2>
      <ul className={lista}>{children}</ul>
    </section>
  );
}

export function LinhaDeLink({
  href,
  icone,
  nome,
  dica,
  estado,
}: {
  href: string;
  icone: string;
  nome: string;
  dica?: string;
  estado?: ReactNode;
}) {
  return (
    <li>
      <Link href={href} className={linha}>
        <Conteudo icone={icone} nome={nome} dica={dica} estado={estado} />
      </Link>
    </li>
  );
}
