"use client";
import { useState } from "react";

/**
 * Botão de copiar o localizador. Se o navegador não deixar copiar, seleciona o código
 * na tela para a pessoa copiar à mão. O aviso "copiado" é lido pelo leitor de tela.
 */
export function CopiarLocalizador({ codigo, alvoId }: { codigo: string; alvoId: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      const alvo = document.getElementById(alvoId);
      const selecao = window.getSelection();
      if (!alvo || !selecao) return;
      const faixa = document.createRange();
      faixa.selectNodeContents(alvo);
      selecao.removeAllRanges();
      selecao.addRange(faixa);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={copiar}
        aria-label={`Copiar o localizador ${codigo}`}
        className={`hover:text-texto-forte inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg ${
          copiado ? "text-sucesso" : "text-apagado"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          {copiado ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M9 9h10v10H9zM5 15V5h10" />}
        </svg>
      </button>
      <span role="status" className="sr-only">
        {copiado ? "Localizador copiado" : ""}
      </span>
    </>
  );
}
