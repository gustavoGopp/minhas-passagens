import type { ReactNode } from "react";
import { SectionTitle } from "@/components/ui";

/** Um grupo de Gastos: título, linhas com um fio entre elas e uma nota opcional embaixo. */
export function Grupo({
  id,
  titulo,
  nota,
  children,
}: {
  id: string;
  titulo: string;
  nota?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <SectionTitle id={id}>{titulo}</SectionTitle>
      <ul className="divide-linha border-linha flex flex-col divide-y border-y">{children}</ul>
      {nota ? <p className="text-apagado text-sm">{nota}</p> : null}
    </section>
  );
}

/** Uma linha: o nome em tinta e o apoio embaixo; o valor à direita, na letra de placa. */
export function Linha({
  nome,
  apoio,
  valor,
  apoioDoValor,
  placa = false,
  barra = null,
}: {
  nome: string;
  apoio?: string;
  valor: string;
  apoioDoValor?: string;
  /** Nome na letra de placa (rotas com códigos de aeroporto). */
  placa?: boolean;
  /** Largura da barra embaixo da linha, de 0 a 100 (`barras`); null: sem barra. */
  barra?: number | null;
}) {
  return (
    <li className="flex min-h-12 flex-col justify-center gap-2 py-3">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={`text-texto-forte ${placa ? "font-placa text-lg font-semibold" : ""}`}>
            {nome}
          </span>
          {apoio ? <span className="text-apagado text-sm">{apoio}</span> : null}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="font-placa text-texto-forte text-xl font-semibold tabular-nums">
            {valor}
          </span>
          {apoioDoValor ? <span className="text-apagado text-sm">{apoioDoValor}</span> : null}
        </span>
      </span>
      {barra == null ? null : (
        <span aria-hidden data-barra className="bg-fundo-sutil block h-1 w-full rounded-sm">
          <span className="bg-linha-forte block h-full rounded-sm" style={{ width: `${barra}%` }} />
        </span>
      )}
    </li>
  );
}
