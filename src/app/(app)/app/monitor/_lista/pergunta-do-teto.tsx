"use client";
import { useActionState } from "react";
import { bloco, button, Estado } from "@/components/ui";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import type { PerguntaDoTrecho } from "@/lib/prices/historico";
import { reaisCurtos } from "@/lib/prices/lista";
import { responderTetoAction, type RespostaNaTela } from "./teto-actions";

/** A pergunta do teto de cada trecho. O teto só muda com o toque; o "não" também fica guardado. */
export function PerguntasDoTeto({ perguntas }: { perguntas: PerguntaDoTrecho[] }) {
  const [resposta, responder, enviando] = useActionState<RespostaNaTela | null, FormData>(
    responderTetoAction,
    null,
  );
  return (
    <>
      <div role="status" className="contents">
        {resposta ? <Estado tom={resposta.ok ? "ok" : "problema"}>{resposta.texto}</Estado> : null}
      </div>
      {perguntas.map((p) => (
        <form
          key={`${p.origin}-${p.destination}`}
          action={responder}
          aria-label={`Teto de ${cidadeCurta(p.origin)} para ${cidadeCurta(p.destination)}`}
          className={`${bloco} flex flex-col gap-3`}
        >
          <input type="hidden" name="origin" value={p.origin} />
          <input type="hidden" name="destination" value={p.destination} />
          <input type="hidden" name="pergunta" value={p.pergunta} />
          <input type="hidden" name="sugerido" value={p.sugeridoCents} />
          <div className="flex flex-col gap-1">
            <p className="text-apagado text-sm">
              {cidadeCurta(p.origin)} → {cidadeCurta(p.destination)}, teto de{" "}
              {reaisCurtos(p.tetoCents)}
            </p>
            <p className="font-placa text-texto-forte text-lg leading-tight font-semibold">
              {p.frase}
            </p>
            <p className="text-texto-medio">{p.motivo}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button name="resposta" value="sim" disabled={enviando} className={button.secondary}>
              Mudar para {reaisCurtos(p.sugeridoCents)}
            </button>
            <button name="resposta" value="nao" disabled={enviando} className={button.secondary}>
              Deixar como está
            </button>
          </div>
        </form>
      ))}
    </>
  );
}
