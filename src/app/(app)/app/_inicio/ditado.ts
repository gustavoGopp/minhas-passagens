"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { escutar, type Reconhecedor } from "@/lib/conversa/escuta";

/**
 * O microfone do navegador (Web Speech API). Quem ouve e transcreve é o navegador da
 * pessoa, sem custo e sem passar pelo app: aqui chega só o texto. Navegador sem isso
 * (Firefox) não mostra o botão, e o microfone do teclado continua servindo.
 */
declare global {
  interface Window {
    SpeechRecognition?: new () => Reconhecedor;
    webkitSpeechRecognition?: new () => Reconhecedor;
  }
}

const NO_TECLADO = "Use o microfone do teclado.";
const ERROS: Record<string, string> = {
  "not-allowed": `O navegador não liberou o microfone. Libere ao lado do endereço do site. ${NO_TECLADO}`,
  recusado: `O microfone não funciona neste navegador. ${NO_TECLADO}`,
  "service-not-allowed": `O microfone não funciona neste navegador. ${NO_TECLADO}`,
  "audio-capture": "Não achei um microfone neste aparelho.",
  network: "Sem conexão para ouvir. Tente de novo ou escreva.",
  "no-speech": "Não ouvi nada. Toque no microfone e fale de novo.",
};

const nuncaMuda = () => () => {};
const construtor = () => window.SpeechRecognition ?? window.webkitSpeechRecognition;

/**
 * `aoOuvir`: o texto até agora. `aoTerminar`: a frase inteira, quando a pessoa termina (`escuta.ts`).
 * Frase longa demais ou que o navegador não deu por certa fica no campo, para a pessoa enviar.
 */
export function useDitado(
  maximo: number,
  aoOuvir: (texto: string) => void,
  aoTerminar: (texto: string) => void,
) {
  const existe = useSyncExternalStore(
    nuncaMuda,
    () => Boolean(construtor()),
    () => false,
  );
  const [ouvindo, setOuvindo] = useState(false);
  const [erro, setErro] = useState("");
  const atual = useRef<ReturnType<typeof escutar> | null>(null);

  /** Para sem enviar, e tira o aviso de erro. */
  function largar() {
    atual.current?.largar();
    atual.current = null;
    setOuvindo(false);
    setErro("");
  }
  useEffect(
    () => () => {
      atual.current?.largar();
      atual.current = null;
      // A tela fica guardada ao navegar: sem isto, voltaria "Ouvindo…" com o microfone fechado.
      setOuvindo(false);
    },
    [],
  );

  function comecar(noCampo: string) {
    const Reconhecer = construtor();
    if (!Reconhecer || atual.current) return;
    setErro("");
    setOuvindo(true);
    let acabou = false;
    const escuta = escutar(Reconhecer, noCampo, aoOuvir, ({ dito, certo, erro: codigo }) => {
      acabou = true;
      atual.current = null;
      setOuvindo(false);
      if (codigo) setErro(ERROS[codigo] ?? "Não consegui ouvir. Tente de novo ou escreva.");
      else if (dito.length > maximo) setErro("Ficou longo demais. Encurte e toque em Enviar.");
      else if (!certo) setErro("Confira o que eu ouvi e toque em Enviar.");
      else aoTerminar(dito);
    });
    // O navegador pode recusar na hora, antes de `escutar` devolver.
    if (!acabou) atual.current = escuta;
  }

  return {
    existe,
    ouvindo,
    erro,
    comecar,
    /** Terminou de falar: envia o que ouviu. */
    parar: () => atual.current?.parar(),
    largar,
  };
}
