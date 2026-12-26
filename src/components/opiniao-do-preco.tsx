import type { Opiniao } from "@/lib/prices/opiniao";

/**
 * O que o histórico do trecho diz de um preço ("Barato e dentro do teto. Compre."): a palavra
 * em destaque e o resto da frase. Só texto, para caber em qualquer lista ou bloco.
 */
export function OpiniaoDoPreco({
  opiniao,
  comBase = false,
}: {
  opiniao: Opiniao;
  /** Diz também com quantos preços comparou. */
  comBase?: boolean;
}) {
  const { nivel, frase } = opiniao;
  const palavra = nivel && frase.match(/^(Barato|Normal|Caro)/)?.[0];
  return (
    <span className="text-texto-medio text-sm">
      {palavra ? (
        <span
          className={`font-semibold ${nivel === "barato" ? "text-sucesso" : "text-texto-forte"}`}
        >
          {palavra}
        </span>
      ) : null}
      {palavra ? frase.slice(palavra.length) : frase}
      {comBase && nivel ? (
        <span className="text-apagado">
          {" "}
          Comparei com {opiniao.precos} preços de {opiniao.datas} datas.
        </span>
      ) : null}
    </span>
  );
}
