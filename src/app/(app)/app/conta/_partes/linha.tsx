import Link from "next/link";
import { lista } from "@/components/ui";
import type { ReactNode } from "react";

/** Desenhos dos ícones de Mais (traço de 24 × 24). */
export const ICONE = {
  passagens:
    "M21 12.5c0-.7-.6-1.2-1.5-1.2h-4.8L10.2 4H8.5l2.3 7.3H6.4L4.8 9.2H3.4l1 3.3-1 3.3h1.4l1.6-2.1h4.4L8.5 21h1.7l4.5-7.3h4.8c.9 0 1.5-.5 1.5-1.2z",
  creditos:
    "M3.5 9V7a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v2a3 3 0 0 0 0 6v2a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-2a3 3 0 0 0 0-6zM14.5 6v12",
  notificacoes: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4",
  perfil: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  integracoes:
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  calendario: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  exportar: "M12 4v10M8 10.5l4 4 4-4M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3",
  sair: "M14 4.5H6.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H14M10 12h10M16.5 8.5 20 12l-3.5 3.5",
  problema: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
} as const;

export function Icone({ d, className = "text-apagado" }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/** O fundo redondo do ícone de uma linha. */
export function Redondo({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ceu-fundo flex h-9 w-9 items-center justify-center rounded-full">
      {children}
    </span>
  );
}

/** Classe de uma linha de Mais: a linha inteira é o toque, com 48 px de altura ou mais. */
export const linha =
  "hover:bg-fundo-sutil -mx-2 grid min-h-12 w-[calc(100%+1rem)] rounded-lg px-2 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3 text-left";

/** Ícone, nome, dica (só quando o nome sozinho não diz o que tem dentro) e a setinha. */
export function Conteudo({ icone, nome, dica }: { icone: string; nome: string; dica?: string }) {
  return (
    <>
      <Redondo>
        <Icone d={icone} className="text-ceu" />
      </Redondo>
      <span className="flex flex-col">
        <span className="text-texto-forte">{nome}</span>
        {dica ? <span className="text-apagado text-sm">{dica}</span> : null}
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
}: {
  href: string;
  icone: string;
  nome: string;
  dica?: string;
}) {
  return (
    <li>
      <Link href={href} className={linha}>
        <Conteudo icone={icone} nome={nome} dica={dica} />
      </Link>
    </li>
  );
}
