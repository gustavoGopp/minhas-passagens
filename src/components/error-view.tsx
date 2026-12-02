"use client";
import Link from "next/link";
import { useEffect } from "react";
import { acaoDeLinha, button, Estado } from "@/components/ui";

/**
 * Tela de erro em pt-BR (error.tsx), no visual A3: o que houve com ícone e palavra,
 * "Tentar de novo" e o caminho para o Início. Mostra o código do erro (digest) para
 * cruzar com o registro do servidor, sem expor a mensagem técnica.
 */
export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    error instanceof Error && "digest" in error
      ? String((error as { digest?: string }).digest)
      : null;
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex flex-col items-start gap-3 py-8" role="alert">
      <Estado tom="problema">Algo deu errado</Estado>
      <h1 className="text-2xl font-semibold tracking-tight">Não conseguimos carregar esta tela</h1>
      <p className="text-texto-medio">
        Isso costuma passar em alguns segundos. Seus dados estão salvos.
      </p>
      <button type="button" onClick={() => retry()} className={button.primary}>
        Tentar de novo
      </button>
      <Link href="/app" className={acaoDeLinha}>
        Ir para o Início <span aria-hidden>›</span>
      </Link>
      {digest ? <p className="text-apagado text-sm">Código do erro: {digest}</p> : null}
    </main>
  );
}
