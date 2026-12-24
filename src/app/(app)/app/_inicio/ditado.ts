"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { juntarOuvido } from "@/lib/conversa/ouvido";

/**
 * O microfone do navegador (Web Speech API). Quem ouve e transcreve é o navegador da
 * pessoa, sem custo e sem passar pelo app: aqui chega só o texto. Navegador sem isso
 * (Firefox) não mostra o botão, e o microfone do teclado continua servindo.
 */
interface Resultado {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
interface Reconhecedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: Resultado) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
declare global {
  interface Window {
    SpeechRecognition?: new () => Reconhecedor;
    webkitSpeechRecognition?: new () => Reconhecedor;
  }
}

const NO_TECLADO = "Use o microfone do teclado.";
const ERROS: Record<string, string> = {
  "not-allowed": `O navegador não liberou o microfone. Libere ao lado do endereço do site. ${NO_TECLADO}`,
  "service-not-allowed": `O microfone não funciona neste navegador. ${NO_TECLADO}`,
  "audio-capture": "Não achei um microfone neste aparelho.",
  network: "Sem conexão para ouvir. Tente de novo ou escreva.",
  "no-speech": "Não ouvi nada. Toque no microfone e fale de novo.",
};

const nuncaMuda = () => () => {};
const construtor = () => window.SpeechRecognition ?? window.webkitSpeechRecognition;

/**
 * `aoOuvir`: o texto até agora. `aoTerminar`: a frase inteira, quando a pessoa para de falar.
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
  const atual = useRef<Reconhecedor | null>(null);

  /** Para sem enviar, e tira o aviso de erro. */
  function largar() {
    const r = atual.current;
    atual.current = null;
    r?.abort();
    setOuvindo(false);
    setErro("");
  }
  useEffect(
    () => () => {
      const r = atual.current;
      atual.current = null;
      r?.abort();
    },
    [],
  );

  function comecar() {
    const Reconhecer = construtor();
    if (!Reconhecer || atual.current) return;
    const r = new Reconhecer();
    let dito = "";
    let certo = false;
    let falhou = "";
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      if (atual.current !== r) return;
      dito = juntarOuvido(Array.from(e.results, (x) => x[0]?.transcript ?? ""));
      certo = Array.from(e.results).every((x) => x.isFinal);
      aoOuvir(dito);
    };
    r.onerror = (e) => {
      falhou = ERROS[e.error] ?? "Não consegui ouvir. Tente de novo ou escreva.";
    };
    r.onend = () => {
      if (atual.current !== r) return;
      atual.current = null;
      setOuvindo(false);
      if (falhou) setErro(falhou);
      else if (!dito) setErro(ERROS["no-speech"]);
      else if (dito.length > maximo) setErro("Ficou longo demais. Encurte e toque em Enviar.");
      else if (!certo) setErro("Confira o que eu ouvi e toque em Enviar.");
      else aoTerminar(dito);
    };
    atual.current = r;
    setErro("");
    setOuvindo(true);
    try {
      r.start();
    } catch {
      atual.current = null;
      setOuvindo(false);
      setErro(ERROS["service-not-allowed"]);
    }
  }

  return {
    existe,
    ouvindo,
    erro,
    comecar,
    /** Terminou de falar: envia o que ouviu. */
    parar() {
      const r = atual.current;
      r?.stop();
      // Há navegador que não avisa o fim: sem isto, ficaria "Ouvindo…" para sempre.
      setTimeout(() => {
        if (!r || atual.current !== r) return;
        r.onend?.();
        r.abort();
      }, 3000);
    },
    largar,
  };
}
