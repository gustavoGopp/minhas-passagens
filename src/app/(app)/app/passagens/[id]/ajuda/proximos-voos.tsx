"use client";
import Link from "next/link";
import { useActionState } from "react";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, bloco, button, lista } from "@/components/ui";
import type { LinhaDeVoo } from "@/lib/protecao/tela";
import { proximosVoosAction } from "./actions";

export function ProximosVoos({ passagem, voo }: { passagem: string; voo: string }) {
  const [estado, buscar] = useActionState(proximosVoosAction, {});
  const { linhas, erro, semChave } = estado;
  return (
    <form action={buscar} className="flex flex-col gap-3">
      <input type="hidden" name="passagem" value={passagem} />
      <input type="hidden" name="voo" value={voo} />
      <div aria-live="polite">
        {linhas ? <Lista linhas={linhas} /> : null}
        {erro ? <p className={bloco}>{erro}</p> : null}
        {semChave ? (
          <Link href="/app/ajustes?ver=chaves" className={acaoDeLinha}>
            Cadastrar em Ajustes <span aria-hidden>›</span>
          </Link>
        ) : null}
      </div>
      {linhas ? null : (
        <PendingButton className={`${button.secondary} self-start`} pendingLabel="Procurando…">
          Ver próximos voos
        </PendingButton>
      )}
    </form>
  );
}

function Lista({ linhas }: { linhas: LinhaDeVoo[] }) {
  if (!linhas.length)
    return (
      <p className={bloco}>
        Não achei voo direto à venda nesse dia nem no seguinte. Pergunte à companhia.
      </p>
    );
  return (
    <>
      <ul className={lista}>
        {linhas.map((l) => {
          const conteudo = (
            <>
              <span className="font-placa text-3xl font-bold tabular-nums">{l.hora}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{l.dia}</span>
                <span className="text-apagado text-sm">{l.quem}</span>
              </span>
              <span className="font-placa text-lg font-semibold">{l.preco}</span>
            </>
          );
          const classe = "flex min-h-14 items-center gap-4 py-2";
          return (
            <li key={`${l.dia} ${l.hora} ${l.quem}`}>
              {l.url ? (
                <a href={l.url} target="_blank" rel="noopener noreferrer" className={classe}>
                  {conteudo}
                  <span aria-hidden className="text-apagado">
                    ›
                  </span>
                  <span className="sr-only">, abrir no Google em outra aba</span>
                </a>
              ) : (
                <div className={classe}>{conteudo}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-apagado pt-2 text-sm">
        O preço é o de venda. No voo que a companhia te der, você não paga nada.
      </p>
    </>
  );
}
