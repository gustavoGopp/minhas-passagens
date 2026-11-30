import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Peças base da interface (mesmo visual em todas as telas). As cores vêm dos
 * tokens de `globals.css`; contraste AA conferido nos dois temas.
 */
export const button = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-xl bg-marca px-4 py-2.5 text-sm font-semibold text-sobre-marca shadow-sm hover:bg-brand-strong dark:hover:bg-brand-dark/90",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-linha-forte bg-superficie px-4 py-2.5 text-sm font-medium text-texto-forte hover:bg-zinc-50 dark:hover:bg-zinc-800",
  danger:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-erro-linha bg-superficie px-4 py-2.5 text-sm font-medium text-erro hover:bg-erro-fundo",
  link: "text-sm font-medium text-marca underline underline-offset-4",
} as const;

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
      className={`flex flex-col gap-3 rounded-2xl border p-4 shadow-sm ${base} ${className}`}
      {...rest}
    >
      {children}
    </section>
  );
}

/** Título de seção em caixa alta discreta (listas: Próximos, Anteriores…). */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-apagado text-xs font-semibold tracking-wider uppercase">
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
    neutral: "bg-zinc-100 text-texto-medio dark:bg-zinc-800",
    brand: "bg-brand-soft text-marca dark:bg-brand-dark-soft",
    warn: "bg-alerta-destaque text-alerta-texto",
    danger: "bg-red-100 text-erro-forte dark:bg-red-950",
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
