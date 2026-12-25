"use client";
import { useEffect, useRef, useState } from "react";
import { bloco, button } from "@/components/ui";
import type { CompraAberta } from "@/lib/comprar/abrir";
import { precoMudou } from "@/lib/comprar/mudou";
import { reaisCurtos } from "@/lib/prices/lista";
import { abrirCompraAction } from "./actions";

const SEM_COMPRA: Record<Exclude<CompraAberta["tipo"], "achou">, string> = {
  "sem-opcao": "Não achei a página de compra deste voo.",
  "sem-chave": "Para abrir direto neste voo, falta a chave da SerpApi em Mais, Integrações.",
  "chave-recusada": "A SerpApi recusou a chave. Confira em Mais, Integrações.",
  "sem-busca": "As buscas grátis deste mês acabaram.",
  falhou: "Não consegui falar com o Google agora.",
};

/**
 * Confere o preço quando a tela abre (nunca no carregamento da página, que o navegador pode
 * adiantar sozinho e gastar uma busca) e mostra o botão que leva à página de compra.
 */
export function AbrirCompra({
  params,
  visto,
  companhia,
  buscaDoDia,
}: {
  params: Record<string, string>;
  visto: number;
  companhia: string;
  /** A busca do Google Flights na data, para quando o voo não abre direto. */
  buscaDoDia: string;
}) {
  const [achado, setAchado] = useState<CompraAberta | null>(null);
  const pediu = useRef(false);
  useEffect(() => {
    if (pediu.current) return;
    pediu.current = true;
    abrirCompraAction(params)
      .then(setAchado)
      .catch(() => setAchado({ tipo: "falhou" }));
  }, [params]);

  return (
    <section aria-live="polite" aria-busy={!achado} className={`${bloco} flex flex-col gap-3`}>
      {!achado ? (
        <p className="text-texto-medio">Conferindo o preço de agora…</p>
      ) : achado.tipo === "achou" ? (
        <Achou opcao={achado.opcao} visto={visto} companhia={companhia} />
      ) : (
        <>
          <p className="text-texto-forte">{SEM_COMPRA[achado.tipo]}</p>
          <p className="text-apagado text-sm">
            Dá para abrir a busca do dia no Google e escolher o voo lá. O app viu este por{" "}
            {reaisCurtos(visto)}; o preço pode ter mudado.
          </p>
          <a href={buscaDoDia} target="_blank" rel="noopener noreferrer" className={button.primary}>
            Ver os voos do dia <span aria-hidden="true">↗</span>
            <span className="sr-only"> (abre em nova aba)</span>
          </a>
        </>
      )}
    </section>
  );
}

function Achou({
  opcao,
  visto,
  companhia,
}: {
  opcao: Extract<CompraAberta, { tipo: "achou" }>["opcao"];
  visto: number;
  companhia: string;
}) {
  return (
    <>
      <div className="flex flex-col">
        <span className="text-apagado text-sm">Agora</span>
        <span className="font-placa text-texto-forte text-4xl leading-tight font-bold tabular-nums">
          {reaisCurtos(opcao.cents)}
        </span>
        <span className="text-texto-medio">{precoMudou(visto, opcao.cents)}</span>
      </div>
      {opcao.companhia ? null : (
        <p className="text-texto-medio text-sm">
          Quem vende é uma agência ({opcao.vendedor}). O site da {companhia} não apareceu.
        </p>
      )}
      <form method="post" action={opcao.url} target="_blank" className="flex flex-col">
        {opcao.campos.map(([nome, valor], i) => (
          <input key={i} type="hidden" name={nome} value={valor} />
        ))}
        <button type="submit" className={button.primary}>
          Abrir a compra na {opcao.vendedor} <span aria-hidden="true">↗</span>
          <span className="sr-only"> (abre em nova aba)</span>
        </button>
      </form>
      <p className="text-apagado text-sm">
        O app só abre a página. Confira lá o dia, a hora e o preço antes de pagar.
      </p>
    </>
  );
}
