import Link from "next/link";
import { Janela } from "@/components/ceu";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, button } from "@/components/ui";
import { ddmm } from "@/lib/semanas/textos";
import type { AcaoDaFrase, FraseDoInicio, TrechoDoDesenho } from "@/lib/semanas/tudo-certo";
import { marcarSemViagemAction } from "../semanas/actions";

/**
 * A frase do Início: "Tudo certo até 23/01", o que falta ou a dúvida, com a prova embaixo
 * (regras em `src/lib/semanas/tudo-certo.ts`). As janelas são os trechos das próximas
 * semanas: a que falta é o lugar vazio, tracejado; sem certeza, elas perdem a cor.
 */
export function TudoCerto({ frase }: { frase: FraseDoInicio }) {
  const semCerteza = frase.tipo === "nao-sei" || frase.tipo === "desconectado";
  return (
    <section
      aria-labelledby="tudo-certo"
      className="bg-superficie flex flex-col gap-4 rounded-3xl p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8"
    >
      {frase.trechos.length ? <Trechos trechos={frase.trechos} apagados={semCerteza} /> : null}
      <div className="flex min-w-0 flex-col gap-2 lg:order-first">
        <h2
          id="tudo-certo"
          className="font-placa text-texto-forte text-4xl leading-none font-bold text-balance"
        >
          {frase.titulo}
        </h2>
        {frase.linhas.map((l) => (
          <p key={l} className="text-texto-medio">
            {l}
          </p>
        ))}
        {frase.acoes.length ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1">
            {frase.acoes.map((a) => (
              <Acao key={a.tipo} acao={a} />
            ))}
          </div>
        ) : null}
        {frase.aviso ? (
          <p className="text-texto-medio flex flex-wrap items-center gap-x-3">
            {frase.aviso.texto}
            <Link href={frase.aviso.href} className={acaoDeLinha}>
              Conferir<span className="sr-only"> em Importar</span> <span aria-hidden>›</span>
            </Link>
          </p>
        ) : null}
        {frase.prova ? <p className="text-apagado text-sm">{frase.prova}</p> : null}
      </div>
    </section>
  );
}

const ROTULO = {
  "ver-voo": "Ver esse voo",
  conferir: "Conferir",
  reconectar: "Reconectar o Gmail",
  "ja-comprei": "Já comprei",
  "nao-viajo": "Não viajo",
  "ja-voltei": "Já voltei",
} as const;

function Acao({ acao }: { acao: AcaoDaFrase }) {
  if ("href" in acao)
    return (
      <Link
        href={acao.href}
        className={acao.tipo === "ja-comprei" ? acaoDeLinha : button.secondary}
      >
        {ROTULO[acao.tipo]}
      </Link>
    );
  const { de, para, dia } = acao.trecho;
  return (
    <form action={marcarSemViagemAction}>
      {Object.entries({ de, para, dia }).map(([nome, valor]) => (
        <input key={nome} type="hidden" name={nome} value={valor} />
      ))}
      {acao.soltar.map((id) => (
        <input key={id} type="hidden" name="soltar" value={id} />
      ))}
      <PendingButton
        pendingLabel="Marcando…"
        className={acao.tipo === "ja-voltei" ? button.secondary : acaoDeLinha}
      >
        {ROTULO[acao.tipo]}
      </PendingButton>
    </form>
  );
}

/** Só desenho: a frase ao lado já diz quantos são e qual falta. */
function Trechos({ trechos, apagados }: { trechos: TrechoDoDesenho[]; apagados: boolean }) {
  return (
    <div
      aria-hidden
      data-trechos={trechos.map((t) => t.tipo).join(" ")}
      className="flex flex-wrap gap-x-2 gap-y-3 lg:shrink-0"
    >
      {trechos.map((t, i) => (
        <span key={`${t.dia}-${i}`} className="flex w-8 flex-col items-center gap-1">
          {t.tipo === "comprado" ? (
            <Janela
              origem={t.origem}
              hora={t.hora}
              className={`h-10.5 w-8 ${apagados ? "opacity-60 grayscale" : ""}`}
            />
          ) : (
            <span className="border-linha-forte h-10.5 w-8 rounded-[14px] border-2 border-dashed" />
          )}
          <span className="font-placa text-apagado text-xs tabular-nums">{ddmm(t.dia)}</span>
        </span>
      ))}
    </div>
  );
}
