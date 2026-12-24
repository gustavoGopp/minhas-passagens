"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, acaoDeResposta, button, campo, Estado } from "@/components/ui";
import { MAX_FRASE } from "@/lib/conversa/schema";
import { conversarAction, type EstadoDaConversa } from "./conversa-actions";

/**
 * "Fale com o app": uma frase, escrita ou ditada pelo microfone do teclado, e a resposta
 * logo embaixo. O que já vale traz Desfazer; o que grava algo novo espera o toque.
 */
export function Conversa() {
  const [estado, agir, esperando] = useActionState<EstadoDaConversa, FormData>(conversarAction, {
    vez: 0,
  });
  const [frase, setFrase] = useState("");
  const [vista, setVista] = useState(0);
  const campoRef = useRef<HTMLInputElement>(null);
  // Resposta nova: limpa o campo. Se deu erro, a frase fica para tentar de novo.
  if (vista !== estado.vez) {
    setVista(estado.vez);
    if (!estado.erro) setFrase("");
  }
  // O app perguntou: o campo já espera a resposta.
  useEffect(() => {
    if (estado.antes && !estado.erro) campoRef.current?.focus();
  }, [estado]);

  return (
    <section aria-labelledby="fale" className="flex flex-col gap-2">
      <form action={agir} className="flex flex-col gap-1">
        <input type="hidden" name="passo" value="frase" />
        <label
          id="fale"
          htmlFor="frase"
          className="font-placa text-texto-forte text-lg font-semibold"
        >
          Fale com o app
        </label>
        <div className="flex gap-2">
          <input
            ref={campoRef}
            id="frase"
            name="frase"
            value={frase}
            onChange={(ev) => setFrase(ev.target.value)}
            maxLength={MAX_FRASE}
            autoComplete="off"
            enterKeyHint="send"
            placeholder={estado.antes ? "Sua resposta" : "Não viajo na semana do dia 14"}
            aria-describedby="fale-dica"
            className={`${campo} placeholder:text-apagado min-w-0 flex-1`}
          />
          <button
            type="submit"
            disabled={esperando}
            aria-busy={esperando}
            className={`${button.secondary} shrink-0 disabled:cursor-wait disabled:opacity-60`}
          >
            Enviar
          </button>
        </div>
        <p id="fale-dica" className="text-apagado text-sm">
          Escreva ou dite pelo microfone do teclado.
        </p>
      </form>
      <div role="status" className="flex flex-col">
        {esperando ? (
          <p className="text-texto-medio">Um momento…</p>
        ) : (
          <Resposta estado={estado} agir={agir} />
        )}
      </div>
    </section>
  );
}

function Resposta({ estado, agir }: { estado: EstadoDaConversa; agir: (fd: FormData) => void }) {
  const { frase, texto, linhas, link, erro, confirmar, desfazer, antes } = estado;
  if (!texto && !erro) return null;
  return (
    <div className="border-linha bg-superficie flex flex-col gap-2 rounded-lg border p-4">
      {frase ? <p className="text-apagado text-sm">Você: “{frase}”</p> : null}
      {erro ? <Estado tom="problema">{erro}</Estado> : <p className="text-texto-forte">{texto}</p>}
      {linhas?.length ? (
        <ul className="divide-linha border-linha text-texto-medio divide-y border-y">
          {linhas.map((l) => (
            <li key={l} className="py-2">
              {l}
            </li>
          ))}
        </ul>
      ) : null}
      {confirmar || desfazer || link || antes ? (
        <div className="flex flex-wrap items-center gap-x-5">
          {confirmar ? (
            <>
              <Passo
                agir={agir}
                passo="confirmar"
                dados={confirmar.dados}
                classe={button.secondary}
              >
                {confirmar.rotulo}
              </Passo>
              <Passo agir={agir} passo="largar" classe={acaoDeResposta}>
                Não era isso
              </Passo>
            </>
          ) : null}
          {antes ? (
            <Passo agir={agir} passo="largar" classe={acaoDeResposta}>
              Deixa pra lá
            </Passo>
          ) : null}
          {desfazer ? (
            <Passo agir={agir} passo="desfazer" dados={desfazer} classe={acaoDeResposta}>
              Desfazer
            </Passo>
          ) : null}
          {link ? (
            <Link href={link.href} className={acaoDeLinha}>
              {link.nome} <span aria-hidden>›</span>
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Passo({
  agir,
  passo,
  dados = "",
  classe,
  children,
}: {
  agir: (fd: FormData) => void;
  passo: "confirmar" | "desfazer" | "largar";
  dados?: string;
  classe: string;
  children: string;
}) {
  return (
    <form action={agir}>
      <input type="hidden" name="passo" value={passo} />
      <input type="hidden" name="dados" value={dados} />
      <PendingButton pendingLabel="Um momento…" className={classe}>
        {children}
      </PendingButton>
    </form>
  );
}
