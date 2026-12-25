"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Menu principal (docs/DESIGN.md). Barra de baixo no celular, com 5
 * itens; menu lateral no computador (a partir de 1024 px), com o nome do app, os
 * atalhos de nova passagem e mais um item (Créditos). Só um dos dois aparece por
 * vez. Ícones em SVG próprio, 24 px, traço de 1,8.
 */
const icone = {
  inicio: <path d="M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20" />,
  passagens: <path d="M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 7v12" />,
  precos: <path d="M4 5v14h16M8 14l3-4 3 2.5 5-6.5" />,
  calendario: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="2" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  gastos: <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6" />,
  creditos: (
    <path d="M3.5 9V7a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v2a3 3 0 0 0 0 6v2a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-2a3 3 0 0 0 0-6zM14.5 6v12" />
  ),
  mais: <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth={2.6} />,
  soma: <path d="M12 5v14M5 12h14" />,
  importar: <path d="M12 4v10M8 10.5l4 4 4-4M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />,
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
const MAIS = ["/app/conta", "/app/perfil", "/app/integracoes", "/app/notificacoes"];

interface Item {
  href: string;
  label: string;
  icone: ReactNode;
  ativo: (p: string) => boolean;
}

/** No celular não há item Passagens: a lista e as passagens acendem "Início". */
const inicio = (comPassagens: boolean): Item => ({
  href: "/app",
  label: "Início",
  icone: icone.inicio,
  ativo: (p) =>
    p === "/app" ||
    comeca(
      p,
      "/app/conferir",
      "/app/avisos",
      "/app/semanas",
      "/app/compras",
      ...(comPassagens ? ["/app/passagens"] : []),
    ),
});
const PASSAGENS: Item = {
  href: "/app/passagens",
  label: "Passagens",
  icone: icone.passagens,
  ativo: (p) => comeca(p, "/app/passagens"),
};
const PRECOS: Item = {
  href: "/app/monitor",
  label: "Preços",
  icone: icone.precos,
  ativo: (p) => comeca(p, "/app/monitor"),
};
const CALENDARIO: Item = {
  href: "/app/calendario",
  label: "Calendário",
  icone: icone.calendario,
  ativo: (p) => comeca(p, "/app/calendario"),
};
const GASTOS: Item = {
  href: "/app/gastos",
  label: "Gastos",
  icone: icone.gastos,
  ativo: (p) => comeca(p, "/app/gastos"),
};
const CREDITOS: Item = {
  href: "/app/creditos",
  label: "Créditos",
  icone: icone.creditos,
  ativo: (p) => comeca(p, "/app/creditos"),
};
const mais = (comCreditos: boolean): Item => ({
  href: "/app/conta",
  label: "Mais",
  icone: icone.mais,
  ativo: (p) => comeca(p, ...MAIS, ...(comCreditos ? ["/app/creditos"] : [])),
});

/** No celular, Créditos mora em "Mais". */
const ITENS_CELULAR = [inicio(true), PRECOS, CALENDARIO, GASTOS, mais(true)];
const ITENS_LATERAL = [inicio(false), PASSAGENS, PRECOS, CALENDARIO, GASTOS, CREDITOS, mais(false)];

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
      <ul className="mx-auto flex w-full max-w-3xl">
        {ITENS_CELULAR.map((item) => {
          const ativo = pathname != null && item.ativo(pathname);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={ativo ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[13px] ${
                  ativo ? "text-texto-forte font-semibold" : "text-apagado hover:text-texto-forte"
                }`}
              >
                <span
                  className={`flex h-7 w-14 items-center justify-center rounded-full ${ativo ? "bg-ceu-fundo text-ceu" : ""}`}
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
      <div className="flex flex-col gap-2">
        <Link
          href="/app/passagens/nova"
          className="bg-ceu-fundo text-ceu hover:ring-ceu font-placa flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-base font-semibold hover:ring-2"
        >
          <Icone className="h-4 w-4">{icone.soma}</Icone>
          Nova passagem
        </Link>
        <Link
          href="/app/passagens/importar"
          className="text-apagado hover:text-texto-forte flex min-h-11 items-center gap-2 px-3 text-sm"
        >
          <Icone className="h-4 w-4">{icone.importar}</Icone>
          Importar do Gmail
        </Link>
      </div>
      <nav aria-label="Principal">
        <ul className="flex flex-col gap-1">
          {ITENS_LATERAL.map((item) => {
            const ativo = pathname != null && item.ativo(pathname);
            return (
              <li key={item.href}>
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
