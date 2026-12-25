"use client";
import { useEffect } from "react";
import { semParametro } from "@/lib/aviso-salvo";
import { Estado } from "./ui";

/**
 * Aviso de "salvo" (regra 9 de docs/DESIGN.md): uma linha discreta, com ícone e palavra, sem
 * animação. Quando o aviso veio no endereço (`parametro`), ele sai do endereço assim
 * que aparece: recarregar a página ou voltar a ela não repete o aviso.
 */
export function AvisoSalvo({ texto, parametro }: { texto: string; parametro?: string }) {
  useEffect(() => {
    if (!parametro) return;
    const { pathname, search, hash } = window.location;
    const atual = `${pathname}${search}${hash}`;
    const limpo = semParametro(atual, parametro);
    if (limpo !== atual) window.history.replaceState(window.history.state, "", limpo);
  }, [parametro]);
  return (
    <p role="status">
      <Estado tom="ok">{texto}</Estado>
    </p>
  );
}
