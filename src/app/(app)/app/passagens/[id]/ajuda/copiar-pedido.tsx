"use client";
import { useState } from "react";
import { button } from "@/components/ui";

/** O pedido pronto num campo só de leitura: se o navegador não copiar, fica selecionado. */
export function CopiarPedido({ pedido }: { pedido: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(pedido);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 4000);
    } catch {
      const alvo = document.getElementById("pedido");
      const selecao = window.getSelection();
      if (alvo && selecao) selecao.selectAllChildren(alvo);
    }
  }
  return (
    <>
      <p id="pedido" className="border-linha-forte border-l-2 pl-3 whitespace-pre-line">
        {pedido}
      </p>
      <button type="button" onClick={copiar} className={`${button.primary} self-start`}>
        {copiado ? "Copiado" : "Copiar pedido"}
      </button>
      <span role="status" className="sr-only">
        {copiado ? "Pedido copiado" : ""}
      </span>
    </>
  );
}
