"use client";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { PendingButton } from "@/components/pending-button";
import { Abridor, acaoDeLinha, acaoDeResposta, button, campo, Estado } from "@/components/ui";
import { MAX_FRASE } from "@/lib/conversa/schema";
import { conversarAction, type EstadoDaConversa } from "./conversa-actions";
import { Blocos } from "./conversa-blocos";
import { CartaoDoPlano, LinhasDoResultado } from "./conversa-plano";
import { useDitado } from "./ditado";

/**
 * "Fale com o app": uma frase, escrita ou falada no microfone, e a resposta logo embaixo. O
 * app lembra as últimas falas ("e a volta?"), que ficam recolhidas embaixo da resposta.
 * O que foi falado vai sozinho depois de 4 segundos de silêncio, ou no toque. O que já vale traz Desfazer; o que grava algo novo espera o toque.
 */
export function Conversa() {
  const [estado, agir, esperando] = useActionState<EstadoDaConversa, FormData>(conversarAction, {
    vez: 0,
  });
  const [frase, setFrase] = useState("");
  const [vista, setVista] = useState(0);
  /** A última frase enviada, para aparecer enquanto a resposta não vem. */
  const [enviada, setEnviada] = useState("");
  const campoRef = useRef<HTMLInputElement>(null);
  // Resposta a uma frase: limpa o campo. Se deu erro, a frase fica para tentar de novo; depois
  // de um toque (Confirmar, outra conversa), o que ela já começou a escrever também fica.
  if (vista !== estado.vez) {
    setVista(estado.vez);
    if (estado.frase && !estado.erro) setFrase("");
  }
  // O app perguntou: o campo já espera a resposta.
  useEffect(() => {
    if (estado.antes && !estado.erro) campoRef.current?.focus();
  }, [estado]);

  const ditado = useDitado(MAX_FRASE, setFrase, (texto) => {
    const fd = new FormData();
    fd.set("passo", "frase");
    fd.set("frase", texto);
    // Fora da transição: dentro dela, o React só mostraria a frase depois da resposta.
    setEnviada(texto);
    startTransition(() => agir(fd));
  });

  return (
    // Qualquer envio daqui (a frase, Salvar, Desfazer) fecha o microfone: nada vai depois, sozinho.
    <section
      aria-labelledby="fale"
      className="flex flex-col gap-2"
      onSubmit={() => ditado.largar()}
    >
      <form action={agir} onSubmit={() => setEnviada(frase.trim())} className="flex flex-col gap-1">
        <input type="hidden" name="passo" value="frase" />
        <label
          id="fale"
          htmlFor="frase"
          className="font-placa text-texto-forte text-lg font-semibold"
        >
          Fale com o app
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              ref={campoRef}
              id="frase"
              name="frase"
              value={frase}
              onChange={(ev) => {
                // Corrigiu à mão: vale o que está escrito, e a pessoa é quem envia.
                ditado.largar();
                setFrase(ev.target.value);
              }}
              maxLength={MAX_FRASE}
              autoComplete="off"
              enterKeyHint="send"
              placeholder={
                ditado.ouvindo
                  ? "Pode falar"
                  : estado.antes
                    ? "Sua resposta"
                    : "O que falta comprar em janeiro?"
              }
              aria-describedby="fale-dica"
              className={`${campo} placeholder:text-apagado ${ditado.existe ? "pr-12" : ""}`}
            />
            {ditado.existe ? <Microfone ditado={ditado} frase={frase} travado={esperando} /> : null}
          </div>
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
          {ditado.ouvindo
            ? "Ouvindo… pode pausar para pensar. Terminou? Toque no microfone ou espere 4 segundos."
            : ditado.existe
              ? "Escreva ou toque no microfone e fale."
              : "Escreva ou dite pelo microfone do teclado."}
        </p>
      </form>
      <div role="status" className="flex flex-col gap-2">
        {ditado.erro ? <Estado tom="confira">{ditado.erro}</Estado> : null}
        {esperando ? (
          <div className={cartao}>
            {enviada ? <Dito frase={enviada} /> : null}
            <p className="text-texto-medio">Um momento…</p>
          </div>
        ) : (
          <Resposta estado={estado} agir={agir} />
        )}
      </div>
      {esperando ? null : <Antes estado={estado} agir={agir} />}
    </section>
  );
}

/** O que já foi dito nesta conversa, recolhido, e o caminho para começar outra. */
function Antes({ estado, agir }: { estado: EstadoDaConversa; agir: (fd: FormData) => void }) {
  const { conversa = [], erro } = estado;
  if (!conversa.length) return null;
  // A última fala é a resposta que está à mostra, menos quando deu erro.
  const antigas = erro ? conversa : conversa.slice(0, -1);
  return (
    <div className="flex flex-wrap items-start gap-x-5">
      {antigas.length ? (
        <details className="group order-last w-full">
          <Abridor>Ver o que já conversamos</Abridor>
          <ol className="flex flex-col gap-3 pt-1 pb-2">
            {antigas.map((f, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <Dito frase={f.pessoa} />
                <p className="text-texto-medio text-sm whitespace-pre-line">{f.app}</p>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      <Passo agir={agir} passo="nova" classe={acaoDeResposta}>
        Começar outra conversa
      </Passo>
    </div>
  );
}

const cartao = "bg-superficie flex flex-col gap-3 rounded-2xl p-4 sm:p-5";

/** Azulejo de 44 px dentro do campo: toca para falar, toca de novo para terminar. */
function Microfone({
  ditado,
  frase,
  travado,
}: {
  ditado: ReturnType<typeof useDitado>;
  frase: string;
  travado: boolean;
}) {
  const { ouvindo } = ditado;
  return (
    <button
      type="button"
      onClick={ouvindo ? ditado.parar : () => ditado.comecar(frase)}
      disabled={travado}
      aria-pressed={ouvindo}
      aria-label="Falar"
      className={`absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-lg disabled:opacity-60 ${
        ouvindo ? "bg-marca text-sobre-marca" : "text-apagado hover:text-texto-forte"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className={`h-5 w-5 ${ouvindo ? "motion-safe:animate-pulse" : ""}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
      </svg>
    </button>
  );
}

/** "(tocou em Confirmar)" é um toque, não uma fala: vai sem aspas. */
const Dito = ({ frase }: { frase: string }) => (
  <p className="text-apagado text-sm">{frase.startsWith("(") ? frase : `Você: “${frase}”`}</p>
);

function Resposta({ estado, agir }: { estado: EstadoDaConversa; agir: (fd: FormData) => void }) {
  const { frase, texto, blocos, feito, link, erro, confirmar, desfazer, antes, plano, feitos } =
    estado;
  if (!texto && !erro) return null;
  return (
    <div className={cartao}>
      <div className="flex flex-col gap-1">
        {frase ? <Dito frase={frase} /> : null}
        {erro ? (
          <Estado tom="problema">{erro}</Estado>
        ) : feito ? (
          <Estado tom="ok">
            <span className="font-placa text-lg font-semibold">{texto}</span>
          </Estado>
        ) : (
          <p className="font-placa text-texto-forte text-lg font-semibold">{texto}</p>
        )}
      </div>
      {plano ? (
        <CartaoDoPlano key={estado.vez} plano={plano} agir={agir}>
          {blocos?.length ? <Blocos blocos={blocos} /> : null}
        </CartaoDoPlano>
      ) : (
        <>
          {feitos ? <LinhasDoResultado linhas={feitos.linhas} /> : null}
          {blocos?.length ? <Blocos blocos={blocos} /> : null}
        </>
      )}
      {confirmar || desfazer || link || antes || feitos?.tentar || feitos?.desfazer ? (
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
          {feitos?.tentar ? (
            <Passo agir={agir} passo="fazer" dados={feitos.tentar} classe={button.secondary}>
              Tentar de novo
            </Passo>
          ) : null}
          {feitos?.desfazer ? (
            <Passo
              agir={agir}
              passo="desfazer-plano"
              dados={feitos.desfazer}
              classe={acaoDeResposta}
            >
              {feitos.quantos > 1 ? `Desfazer os ${feitos.quantos}` : "Desfazer"}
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
  passo: "confirmar" | "desfazer" | "fazer" | "desfazer-plano" | "largar" | "nova";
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
