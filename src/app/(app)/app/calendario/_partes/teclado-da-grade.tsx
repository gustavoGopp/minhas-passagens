"use client";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { diaVizinho } from "@/lib/calendar/teclado";

const TECLAS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);

/**
 * Teclado na grade do mês: só um dia fica na ordem do Tab (`foco`); as setas, Início
 * e Fim levam o foco a outro dia (a conta está em src/lib/calendar/teclado.ts) e Enter
 * abre o dia, porque cada dia é um link. Sem JavaScript, a grade continua com links.
 */
export function TecladoDaGrade({ foco, children }: { foco: string; children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);

  // Depois de abrir outro dia (ou trocar de mês), o dia da ordem do Tab volta a ser `foco`.
  useEffect(() => {
    for (const a of caixa.current?.querySelectorAll<HTMLAnchorElement>("a[data-dia]") ?? [])
      a.tabIndex = a.dataset.dia === foco ? 0 : -1;
  }, [foco]);

  function andar(e: KeyboardEvent<HTMLDivElement>) {
    if (!TECLAS.has(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const atual = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-dia]");
    if (!atual?.dataset.dia) return;
    e.preventDefault();
    const alvo = diaVizinho(atual.dataset.dia, e.key);
    const proximo = alvo
      ? caixa.current?.querySelector<HTMLAnchorElement>(`a[data-dia="${alvo}"]`)
      : null;
    if (!proximo) return;
    atual.tabIndex = -1;
    proximo.tabIndex = 0;
    proximo.focus();
  }

  return (
    // O teclado é dos links de cada dia; este bloco só escuta as setas que sobem deles.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={caixa} onKeyDown={andar}>
      {children}
    </div>
  );
}
