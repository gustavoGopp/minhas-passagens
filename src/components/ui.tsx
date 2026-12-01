import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Peças base da interface (visual "Painel de embarque", docs/DESIGN.md). As cores
 * vêm dos nomes de `globals.css`; o contraste AA é conferido por
 * scripts/contraste.test.mjs. Um só botão cheio por tela: `primary` (tinta) ou,
 * quando há prazo (fazer check-in), `sinal` (amarelo). Todos com 44 px de altura.
 */
const botaoBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-placa text-base font-semibold";

export const button = {
  primary: `${botaoBase} bg-marca text-sobre-marca hover:bg-marca-forte`,
  sinal: `${botaoBase} bg-sinal text-sobre-sinal hover:ring-2 hover:ring-sobre-sinal`,
  secondary: `${botaoBase} border border-linha-forte text-texto-forte hover:border-texto-forte`,
  danger: `${botaoBase} border border-erro text-erro hover:bg-erro-fundo`,
  link: "text-sm font-medium text-marca underline underline-offset-4",
} as const;

/** Largura de leitura das telas de lista e de formulário no computador. */
export const colunaLeitura = "mx-auto w-full max-w-[800px]";

export function Card({
  children,
  className = "",
  tone = "default",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  tone?: "default" | "warn";
} & React.HTMLAttributes<HTMLElement>) {
  const base =
    tone === "warn"
      ? "border-alerta-linha bg-amber-50 dark:bg-amber-950/40"
      : "border-linha bg-superficie";
  return (
    <section
      className={`flex flex-col gap-3 rounded-2xl border p-4 ${base} ${className}`}
      {...rest}
    >
      {children}
    </section>
  );
}

/** Título de seção, na letra de placa, em caixa normal. */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="font-placa text-texto-forte text-lg font-semibold">
      {children}
    </h2>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "brand" | "warn" | "danger" | "ok";
}) {
  const t = {
    neutral: "bg-fundo-sutil text-texto-medio",
    brand: "bg-marcado text-texto-forte",
    warn: "bg-alerta-destaque text-alerta-texto",
    danger: "bg-erro-fundo text-erro-forte",
    ok: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  }[tone];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}

export function LinkButton({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: keyof typeof button;
  className?: string;
}) {
  return (
    <Link href={href} className={`${button[variant]} ${className}`}>
      {children}
    </Link>
  );
}

/** Caminho de volta das telas de segundo nível, acima do título. */
export function Voltar({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-apagado hover:text-texto-forte inline-flex min-h-11 min-w-11 items-center gap-1.5 pr-2 text-sm hover:underline hover:underline-offset-4"
    >
      <span aria-hidden>‹</span>
      {children}
    </Link>
  );
}
