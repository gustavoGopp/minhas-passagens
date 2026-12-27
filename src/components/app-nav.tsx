"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ICONE } from "./icones";

/**
 * Menu principal (docs/DESIGN.md): quatro abas, na barra de baixo do celular e no menu
 * lateral do computador (a partir de 1024 px), que leva também Ajustes, no pé. No celular,
 * Ajustes fica no alto do Início. Ícones em SVG próprio, 24 px, traço de 1,8.
 */
const icone = {
  inicio: <path d="M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20" />,
  viagens: <path d={ICONE.passagens} />,
  pessoas: <path d={ICONE.pessoas} />,
  dinheiro: <path d={ICONE.dinheiro} />,
  ajustes: <path d={ICONE.ajustes} />,
  aviao: (
    <path
      d="M22 12c0-.8-.9-1.5-2-1.5h-5.2L9.5 3H7.6l2.6 7.5H5.6L3.8 8.2H2.3L3.4 12l-1.1 3.8h1.5l1.8-2.3h4.6L7.6 21h1.9l5.3-7.5H20c1.1 0 2-.7 2-1.5z"
      fill="currentColor"
      stroke="none"
    />
  ),
};

function Icone({ children, className = "h-5 w-5" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} shrink-0`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const comeca = (p: string, ...prefixos: string[]) => prefixos.some((x) => p.startsWith(x));

interface Item {
  href: string;
  label: string;
  icone: ReactNode;
  ativo: (p: string) => boolean;
}

const ABAS: Item[] = [
  { href: "/app", label: "Início", icone: icone.inicio, ativo: (p) => p === "/app" },
  {
    href: "/app/viagens",
    label: "Viagens",
    icone: icone.viagens,
    ativo: (p) =>
      comeca(
        p,
        "/app/viagens",
        "/app/passagens",
        "/app/trecho",
        "/app/nova",
        "/app/comprar",
        "/app/conferir",
      ),
  },
  {
    href: "/app/pessoas",
    label: "Pessoas",
    icone: icone.pessoas,
    ativo: (p) => comeca(p, "/app/pessoas"),
  },
  {
    href: "/app/dinheiro",
    label: "Dinheiro",
    icone: icone.dinheiro,
    ativo: (p) => comeca(p, "/app/dinheiro"),
  },
];
const AJUSTES: Item = {
  href: "/app/ajustes",
  label: "Ajustes",
  icone: icone.ajustes,
  ativo: (p) => comeca(p, "/app/ajustes"),
};

export function AppNav() {
  return <NavList pathname={usePathname()} />;
}

/** Também usada sem item marcado, no esqueleto estático enquanto a rota resolve. */
export function NavList({ pathname }: { pathname: string | null }) {
  return (
    <>
      <BarraDeBaixo pathname={pathname} />
      <MenuLateral pathname={pathname} />
    </>
  );
}

function BarraDeBaixo({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Principal"
      className="border-linha bg-superficie fixed inset-x-0 bottom-0 z-10 border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto flex w-full max-w-md">
        {ABAS.map((item) => {
          const ativo = pathname != null && item.ativo(pathname);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={ativo ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-sm ${
                  ativo ? "text-texto-forte font-semibold" : "text-apagado hover:text-texto-forte"
                }`}
              >
                <span
                  className={`flex h-8 w-16 items-center justify-center rounded-full ${ativo ? "bg-ceu-fundo text-ceu" : ""}`}
                >
                  <Icone>{item.icone}</Icone>
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function MenuLateral({ pathname }: { pathname: string | null }) {
  return (
    <aside className="border-linha bg-superficie sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-6 border-r px-4 py-6 lg:flex">
      <Link
        href="/app"
        className="font-placa text-texto-forte flex min-h-11 items-center gap-2 px-2 text-lg font-semibold"
      >
        <Icone className="h-5 w-5">{icone.aviao}</Icone>
        Minhas Passagens
      </Link>
      <nav aria-label="Principal" className="flex flex-1 flex-col">
        <ul className="flex flex-1 flex-col gap-1">
          {[...ABAS, AJUSTES].map((item) => {
            const ativo = pathname != null && item.ativo(pathname);
            return (
              <li key={item.href} className={item === AJUSTES ? "mt-auto" : undefined}>
                <Link
                  href={item.href}
                  aria-current={ativo ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-base ${
                    ativo
                      ? "bg-ceu-fundo text-ceu font-semibold"
                      : "text-apagado hover:bg-fundo-sutil hover:text-texto-forte"
                  }`}
                >
                  <Icone>{item.icone}</Icone>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
