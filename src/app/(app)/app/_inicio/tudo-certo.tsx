import Link from "next/link";
import { ConselhoDoTrecho } from "@/components/conselho-do-trecho";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, button } from "@/components/ui";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import { companhiaDo } from "@/lib/semanas/compras";
import { semConfirmar } from "@/lib/semanas/textos";
import { enderecoDoTrecho, tetoEmPalavras, type Teto } from "@/lib/semanas/trecho";
import type { AcaoDaFrase, FraseDoInicio } from "@/lib/semanas/tudo-certo";
import type { LinhaPendencia } from "@/lib/trips/pendencias";
import { marcarSemViagemAction } from "../semanas/actions";
import { OutroMeio } from "./precisa-de-voce";

/**
 * A frase do Início: "Tudo certo até 23/01", o que falta ou a dúvida, com a prova embaixo
 * (regras em `src/lib/semanas/tudo-certo.ts`). O trecho que falta é o lugar vazio, tracejado,
 * já com o preço de agora.
 */
export function TudoCerto({
  frase,
  teto,
  outroMeio,
}: {
  frase: FraseDoInicio;
  teto: Teto | undefined;
  outroMeio?: LinhaPendencia["outroMeio"];
}) {
  const { falta, conselho } = frase;
  return (
    <section
      aria-labelledby="tudo-certo"
      className="bg-superficie flex flex-col gap-3 rounded-3xl p-4 sm:p-5"
    >
      <h2
        id="tudo-certo"
        className="font-placa text-texto-forte text-4xl leading-none font-bold text-balance"
      >
        {frase.titulo}
      </h2>
      {conselho ? <ConselhoDoTrecho conselho={conselho} /> : null}
      {/* A primeira linha diz o preço, ou que não há: a caixa ou o conselho já mostra. */}
      {frase.linhas.slice(falta || conselho ? 1 : 0).map((l) => (
        <p key={l} className="text-texto-medio">
          {l}
        </p>
      ))}
      {falta ? <PrecoDoTrecho falta={falta} teto={teto} /> : null}
      {frase.acoes.length ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1">
          {frase.acoes.map((a) => (
            <Acao key={a.tipo} acao={a} />
          ))}
          {outroMeio ? <OutroMeio {...outroMeio} /> : null}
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
    </section>
  );
}

const ROTULO = {
  comprar: "Comprar",
  "ver-trecho": "Ver esse trecho",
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
        className={
          acao.tipo === "ja-comprei"
            ? acaoDeLinha
            : acao.tipo === "comprar"
              ? button.primary
              : button.secondary
        }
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

function PrecoDoTrecho({
  falta: { qual, dia, preco, visto },
  teto,
}: {
  falta: NonNullable<FraseDoInicio["falta"]>;
  teto: Teto | undefined;
}) {
  const tom = teto && tetoEmPalavras(preco.cents, teto);
  return (
    <Link
      href={enderecoDoTrecho(qual, dia)}
      className="border-linha-forte hover:border-ceu flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-dashed p-3"
    >
      <span className="flex min-w-0 flex-col">
        {tom ? (
          <span className={`font-semibold ${tom.dentro ? "text-sucesso" : "text-texto-forte"}`}>
            {tom.texto}
          </span>
        ) : null}{" "}
        <span className="text-apagado text-sm">
          {[diaEHora(preco.date, preco.time), companhiaDo(preco), visto, semConfirmar(preco)]
            .filter(Boolean)
            .join(", ")}
        </span>
      </span>{" "}
      <span className="flex shrink-0 items-center gap-2">
        <span className="font-placa text-texto-forte text-3xl font-bold tabular-nums">
          {reaisCurtos(preco.cents)}
        </span>
        <span aria-hidden className="font-placa text-ceu text-xl">
          ›
        </span>
      </span>
    </Link>
  );
}
