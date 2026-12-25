"use client";
import { useState } from "react";
import { acaoDeResposta, button } from "@/components/ui";
import type { Linha } from "@/lib/conversa/plano-tipos";
import type { EstadoDaConversa } from "./conversa-actions";

type PlanoNaTela = NonNullable<EstadoDaConversa["plano"]>;

const linhaDeItem = "flex min-h-11 items-start gap-3.5 py-3";
/** Alinha a caixa com a primeira linha do título. */
const caixa = "accent-marca mt-0.5 h-5.5 w-5.5 shrink-0";

function Dizeres({
  titulo,
  detalhe,
  valor,
  apagado,
}: {
  titulo: string;
  detalhe: string;
  valor?: string;
  apagado?: boolean;
}) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={`font-placa text-lg leading-6 font-semibold ${apagado ? "text-apagado" : "text-texto-forte"}`}
        >
          {titulo}
        </span>{" "}
        {detalhe ? <span className="text-apagado">{detalhe}</span> : null}
      </span>{" "}
      {valor ? (
        <span className="font-placa text-texto-forte shrink-0 text-xl font-semibold tabular-nums">
          {valor}
        </span>
      ) : null}
    </>
  );
}

/**
 * Vários pedidos num cartão só: cada item com a sua caixa, a dúvida com as opções, e um botão
 * que diz quantos vão. O que fica desmarcado não é feito.
 */
export function CartaoDoPlano({
  plano,
  agir,
  children,
}: {
  plano: PlanoNaTela;
  agir: (fd: FormData) => void;
  /** Avisos e o que fica com a pessoa, entre a lista e o botão. */
  children?: React.ReactNode;
}) {
  const { itens, duvidas, fora, dados } = plano;
  const [fica, setFica] = useState(() => itens.map(() => true));
  const [escolhas, setEscolhas] = useState<Record<number, number>>({});
  const quantos = fica.filter(Boolean).length + Object.keys(escolhas).length;
  const sozinho = itens.length === 1 && !duvidas.length;
  return (
    <form action={agir} className="flex flex-col gap-3">
      <input type="hidden" name="dados" value={dados} />
      <ul className="divide-linha border-linha flex flex-col divide-y border-t">
        {itens.map((item, i) => (
          <li key={i}>
            {sozinho ? (
              <div className={linhaDeItem}>
                <input type="hidden" name="item" value={i} />
                <Dizeres {...item} />
              </div>
            ) : (
              <label className={linhaDeItem}>
                <input
                  type="checkbox"
                  name="item"
                  value={i}
                  checked={fica[i]}
                  onChange={(ev) => setFica(fica.map((v, j) => (j === i ? ev.target.checked : v)))}
                  className={caixa}
                />
                <Dizeres {...item} apagado={!fica[i]} />
              </label>
            )}
          </li>
        ))}
        {duvidas.map((d, i) => (
          <li key={d.pergunta} className="flex gap-3.5 py-3">
            <span
              aria-hidden
              className="font-placa text-ceu w-5.5 shrink-0 text-center text-xl leading-6 font-bold"
            >
              ?
            </span>
            <fieldset className="flex min-w-0 flex-1 flex-col">
              <legend className="font-placa text-texto-forte text-lg leading-6 font-semibold">
                {d.pergunta}
              </legend>
              {d.opcoes.map((o, j) => (
                <label key={j} className="text-texto-forte flex min-h-11 items-center gap-3">
                  <input
                    type="radio"
                    name={`duvida-${i}`}
                    value={j}
                    checked={escolhas[i] === j}
                    onChange={() => setEscolhas({ ...escolhas, [i]: j })}
                    className="accent-marca h-5.5 w-5.5 shrink-0"
                  />
                  {o.rotulo}
                </label>
              ))}
            </fieldset>
          </li>
        ))}
        {fora.map((f) => (
          <li key={f.titulo} className={linhaDeItem}>
            <span aria-hidden className="text-apagado w-5.5 shrink-0 text-center">
              –
            </span>
            <Dizeres {...f} apagado />
          </li>
        ))}
      </ul>
      {children}
      <div className="flex flex-wrap items-center gap-x-5">
        <button
          type="submit"
          name="passo"
          value="fazer"
          disabled={!quantos}
          className={`${button.secondary} disabled:opacity-60`}
        >
          {quantos > 1 ? `Fazer os ${quantos}` : "Fazer"}
        </button>
        <button type="submit" name="passo" value="largar" className={acaoDeResposta}>
          Não era isso
        </button>
      </div>
    </form>
  );
}

const SINAL: Record<Linha["estado"], { desenho: string; cor: string; nome: string }> = {
  feito: { desenho: "m5 12.5 4.5 4.5L19 7.5", cor: "text-sucesso", nome: "Feito:" },
  falhou: { desenho: "M6 6l12 12M18 6 6 18", cor: "text-erro", nome: "Não gravou:" },
  incerto: { desenho: "M12 5v9M12 18.5v.5", cor: "text-erro", nome: "Sem confirmação:" },
  fora: { desenho: "M6 12h12", cor: "text-apagado", nome: "Ficou sem fazer:" },
};

/** O que foi feito, com o que falhou em cima. */
export function LinhasDoResultado({ linhas }: { linhas: Linha[] }) {
  return (
    <ul className="divide-linha border-linha flex flex-col divide-y border-t">
      {linhas.map((l, i) => {
        const { desenho, cor, nome } = SINAL[l.estado];
        return (
          <li key={i} className={linhaDeItem}>
            <svg
              viewBox="0 0 24 24"
              className={`h-6 w-6 shrink-0 ${cor}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d={desenho} />
            </svg>
            <span className="sr-only">{nome}</span>
            <Dizeres {...l} />
          </li>
        );
      })}
    </ul>
  );
}
