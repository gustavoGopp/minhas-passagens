import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Peças base da interface (visual "Janela", docs/DESIGN.md). As cores
 * vêm dos nomes de `globals.css`; o contraste AA é conferido por
 * scripts/contraste.test.mjs. Um só botão cheio por tela: `primary` (tinta) ou,
 * quando há prazo (fazer check-in), `sinal` (amarelo). Todos com 44 px de altura.
 */
const botaoBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-placa text-base font-semibold";

export const button = {
  primary: `${botaoBase} bg-marca text-sobre-marca hover:bg-marca-forte`,
  sinal: `${botaoBase} bg-sinal text-sobre-sinal hover:ring-2 hover:ring-sobre-sinal`,
  secondary: `${botaoBase} bg-ceu-fundo text-ceu hover:ring-2 hover:ring-ceu`,
  danger: `${botaoBase} border border-erro text-erro hover:bg-erro-fundo`,
  link: "text-sm font-medium text-marca underline underline-offset-4",
} as const;

/**
 * Bloco claro de canto redondo, sem borda e sem sombra: o fundo da página é que separa.
 * `lista` é o mesmo bloco com linhas dentro, um fio entre elas.
 */
export const bloco = "bg-superficie rounded-2xl p-4 sm:p-5";
export const lista = "divide-linha bg-superficie flex flex-col divide-y rounded-2xl px-4 sm:px-5";

/** Campo de formulário: letra de 16 px (o iPhone não dá zoom) e 44 px de altura. */
export const campo =
  "min-h-11 w-full rounded-lg border border-linha-forte bg-superficie px-3 text-base text-texto-forte";

/**
 * Ação discreta (regra 5 de docs/DESIGN.md), à direita da linha ou embaixo: letra de placa, sem
 * sublinhado, com 44 px de toque. Quem leva a outra tela ganha a setinha "›".
 */
const acaoBase =
  "font-placa inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1 text-base font-medium";
export const acaoDeLinha = `${acaoBase} text-ceu hover:text-texto-forte`;

/**
 * Resposta da pessoa que o app grava ("Já fiz o check-in", "Cheguei por outro meio"):
 * lida sozinha, a frase parece uma nota, e o sublinhado diz que dá para tocar.
 */
export const acaoDeResposta = `${acaoDeLinha} underline underline-offset-4`;

/** A mesma ação quando apaga ou desliga de vez. */
export const acaoDePerigo = `${acaoBase} text-erro hover:text-erro-forte`;

/** Ação que abre um bloco na própria tela; o `details` leva a classe `group`. */
export function Abridor({ children }: { children: ReactNode }) {
  return (
    <summary className={`${acaoDeLinha} list-none`}>
      {children}
      {/* Só o próprio bloco gira a seta: há abridor dentro de abridor. */}
      <span aria-hidden className="[details[open]>summary>&]:rotate-90">
        ›
      </span>
    </summary>
  );
}

/** Rótulo em cima do campo. */
export const rotulo = "flex flex-col gap-1 text-sm font-medium text-texto-medio";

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
  const base = tone === "warn" ? "bg-fundo-sutil" : "bg-superficie";
  return (
    <section className={`flex flex-col gap-3 rounded-2xl p-4 ${base} ${className}`} {...rest}>
      {children}
    </section>
  );
}

/** Título de seção, na letra de placa, em caixa normal. */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="font-placa text-texto-forte text-xl font-bold">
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
    warn: "bg-fundo-sutil text-texto-forte",
    danger: "bg-erro-fundo text-erro-forte",
    ok: "bg-sucesso text-superficie",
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

/** Caminho de volta das telas de segundo nível, colado ao título que vem embaixo. */
export function Voltar({
  href,
  solto = false,
  children,
}: {
  href: string;
  /** Item direto de uma tela com `gap-6`: puxa o título para perto. */
  solto?: boolean;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={`${acaoDeLinha} self-start pr-2 ${solto ? "-mb-5" : ""}`}>
      <span aria-hidden>‹</span>
      {children}
    </Link>
  );
}

const DESENHO_DO_TOM = {
  ok: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16.2 9.5",
  neutro: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8",
  pendente: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  problema: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
  confira: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
} as const;

const COR_DO_TOM = {
  ok: { icone: "text-sucesso", palavra: "text-texto-forte" },
  neutro: { icone: "text-apagado", palavra: "text-texto-medio" },
  pendente: { icone: "text-texto-forte", palavra: "text-texto-forte" },
  problema: { icone: "text-erro", palavra: "text-erro font-semibold" },
  /** Pede conferência (ano suspeito, horário a conferir): sem vermelho nem âmbar. */
  confira: { icone: "text-texto-forte", palavra: "text-texto-forte font-medium" },
} as const;

/**
 * Estado com ícone e palavra (regra 6 de docs/DESIGN.md): verde só no que funciona ou está
 * feito; vermelho só para problema de verdade.
 */
export function Estado({
  tom,
  children,
}: {
  tom: keyof typeof DESENHO_DO_TOM;
  children: ReactNode;
}) {
  const cor = COR_DO_TOM[tom];
  return (
    <span className="flex items-center gap-1.5">
      <svg
        viewBox="0 0 24 24"
        className={`h-5 w-5 shrink-0 ${cor.icone}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d={DESENHO_DO_TOM[tom]} />
      </svg>
      <span className={cor.palavra}>{children}</span>
    </span>
  );
}

/** Caixa de marcar com o rótulo ao lado; a linha inteira tem 44 px de altura. */
export function Marcar({
  name,
  defaultChecked,
  disabled,
  form,
  children,
}: {
  name: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  /** Id do formulário, quando a caixa fica fora dele. */
  form?: string;
  children: ReactNode;
}) {
  return (
    <label className="text-texto-forte flex min-h-11 w-full items-center gap-3 py-1">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        disabled={disabled}
        form={form}
        className="accent-marca h-5 w-5 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * Chave de ligar e desligar: a mesma caixa de marcar (o leitor de tela e o formulário a
 * tratam igual), com o botão que desliza à direita. Para o que fica ligado; para escolher
 * itens de uma lista, `Marcar`.
 */
export function Chave({
  name,
  defaultChecked,
  disabled,
  form,
  children,
}: {
  name: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  /** Id do formulário, quando a chave fica fora dele. */
  form?: string;
  children: ReactNode;
}) {
  return (
    <label className="text-texto-forte flex min-h-11 w-full items-center justify-between gap-4 py-1">
      <span>{children}</span>
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        disabled={disabled}
        form={form}
        className="chave"
      />
    </label>
  );
}

/** O lugar do conteúdo enquanto ele chega: linhas com fio, sem o texto pular na tela. */
export function Esperando() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4 motion-safe:animate-pulse">
      <span className="sr-only">Carregando…</span>
      <div className={lista}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-4">
            <div className="bg-fundo-sutil h-4 w-16 rounded-sm" />
            <div className="bg-fundo-sutil h-4 flex-1 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Avião e nome do app, para as páginas fora do app (inicial, entrada, privacidade). */
export function Marca() {
  return (
    <Link
      href="/"
      className="font-placa text-texto-forte inline-flex min-h-11 items-center gap-2 text-lg font-semibold"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden>
        <path
          d="M22 12c0-.8-.9-1.5-2-1.5h-5.2L9.5 3H7.6l2.6 7.5H5.6L3.8 8.2H2.3L3.4 12l-1.1 3.8h1.5l1.8-2.3h4.6L7.6 21h1.9l5.3-7.5H20c1.1 0 2-.7 2-1.5z"
          fill="currentColor"
        />
      </svg>
      Minhas Passagens
    </Link>
  );
}
