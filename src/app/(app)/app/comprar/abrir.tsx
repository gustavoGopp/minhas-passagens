"use client";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import { bloco, button, Estado } from "@/components/ui";
import type { CompraAberta } from "@/lib/comprar/abrir";
import { precoMudou } from "@/lib/comprar/mudou";
import { emRecuperacaoJudicial } from "@/lib/comprar/risco";
import { reaisCurtos } from "@/lib/prices/lista";
import { opinar } from "@/lib/prices/opiniao";
import { abrirCompraAction } from "./actions";

/** O histórico do trecho, já resumido no servidor. */
export type Comparacao = Omit<Parameters<typeof opinar>[0], "cents" | "confirmado">;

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
  comparacao,
}: {
  params: Record<string, string>;
  visto: number;
  companhia: string;
  /** A busca do Google Flights na data, para quando o voo não abre direto. */
  buscaDoDia: string;
  comparacao: Promise<Comparacao | null>;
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

  const agencias = achado?.tipo === "achou" ? achado.agencias : [];
  return (
    <div aria-live="polite" className="flex flex-col gap-6">
      <section aria-busy={!achado} className={`${bloco} flex flex-col gap-3`}>
        {!achado ? (
          <p className="text-texto-medio">Conferindo o preço de agora…</p>
        ) : achado.tipo === "achou" ? (
          <Achou opcao={achado.opcao} visto={visto} companhia={companhia} comparacao={comparacao} />
        ) : (
          <>
            <p className="text-texto-forte">{SEM_COMPRA[achado.tipo]}</p>
            <p className="text-apagado text-sm">
              Dá para abrir a busca do dia no Google e escolher o voo lá. O app viu este por{" "}
              {reaisCurtos(visto)}; o preço pode ter mudado.
            </p>
            <a
              href={buscaDoDia}
              target="_blank"
              rel="noopener noreferrer"
              className={button.primary}
            >
              Ver os voos do dia <span aria-hidden="true">↗</span>
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
          </>
        )}
      </section>
      {achado?.tipo === "achou" && agencias.length ? (
        <Agencias agencias={agencias} principal={achado.opcao} />
      ) : null}
    </div>
  );
}

type Opcao = Extract<CompraAberta, { tipo: "achou" }>["opcao"];

/** As agências que custam bem menos que a companhia (regra do dono de 25/12), ou que a agência principal. */
function Agencias({ agencias, principal }: { agencias: Opcao[]; principal: Opcao }) {
  return (
    <section aria-labelledby="agencias" className={`${bloco} flex flex-col gap-4`}>
      <div className="flex flex-col gap-1">
        <h2 id="agencias" className="text-texto-forte font-semibold">
          Mais barato em agência
        </h2>
        <p className="text-texto-medio text-sm">
          O preço pode valer só no Pix. Troca e reembolso são com a agência.
        </p>
      </div>
      {agencias.map((a) => (
        <div key={a.vendedor} className="border-linha flex flex-col gap-3 border-t pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="text-texto-forte font-medium">{a.vendedor}</span>
            <span className="font-placa text-texto-forte text-2xl font-bold tabular-nums">
              {reaisCurtos(a.cents)}
            </span>
            <span className="text-texto-medio w-full text-sm">
              {reaisCurtos(principal.cents - a.cents)} a menos que na {principal.vendedor}
            </span>
          </div>
          <Risco vendedor={a.vendedor} />
          <Formulario opcao={a} className={button.secondary} />
        </div>
      ))}
    </section>
  );
}

function Risco({ vendedor }: { vendedor: string }) {
  if (!emRecuperacaoJudicial(vendedor)) return null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <Estado tom="problema">Risco: em recuperação judicial</Estado>
      <p className="text-texto-medio">
        Se a empresa quebrar antes do voo, reaver o dinheiro pode ser difícil.
      </p>
    </div>
  );
}

/** O botão que leva à página de compra, numa aba nova. */
function Formulario({ opcao, className }: { opcao: Opcao; className: string }) {
  return (
    <form method="post" action={opcao.url} target="_blank" className="flex flex-col">
      {opcao.campos.map(([nome, valor], i) => (
        <input key={i} type="hidden" name={nome} value={valor} />
      ))}
      <button type="submit" className={className}>
        Abrir a compra na {opcao.vendedor} <span aria-hidden="true">↗</span>
        <span className="sr-only"> (abre em nova aba)</span>
      </button>
    </form>
  );
}

/** O preço acabou de vir do Google: está confirmado. */
function OpiniaoDeAgora({
  cents,
  comparacao,
}: {
  cents: number;
  comparacao: Promise<Comparacao | null>;
}) {
  const c = use(comparacao);
  return c && <OpiniaoDoPreco opiniao={opinar({ ...c, cents, confirmado: true })} comBase />;
}

function Achou({
  opcao,
  visto,
  companhia,
  comparacao,
}: {
  opcao: Opcao;
  visto: number;
  companhia: string;
  comparacao: Promise<Comparacao | null>;
}) {
  return (
    <>
      <div className="flex flex-col">
        <span className="text-apagado text-sm">Agora</span>
        <span className="font-placa text-texto-forte text-4xl leading-tight font-bold tabular-nums">
          {reaisCurtos(opcao.cents)}
        </span>
        <span className="text-texto-medio">{precoMudou(visto, opcao.cents)}</span>
        <Suspense fallback={null}>
          <OpiniaoDeAgora cents={opcao.cents} comparacao={comparacao} />
        </Suspense>
      </div>
      {opcao.companhia ? null : (
        <p className="text-texto-medio text-sm">
          Quem vende é uma agência ({opcao.vendedor}). O site da {companhia} não apareceu. O preço
          pode valer só no Pix. Troca e reembolso são com a agência.
        </p>
      )}
      <Risco vendedor={opcao.vendedor} />
      <Formulario opcao={opcao} className={button.primary} />
      <p className="text-apagado text-sm">
        O app só abre a página. Confira lá o dia, a hora e o preço antes de pagar.
      </p>
    </>
  );
}
