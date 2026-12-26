"use client";
import { useId, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { acaoDePerigo, acaoDeLinha, button } from "@/components/ui";
import {
  cartaoValido,
  chaveDoCartao,
  tamanhoDoCartao,
  type CartaoGuardado,
} from "@/lib/cartao-de-embarque";

const MUDOU = "mp-cartao";

function ouvir(mudou: () => void) {
  window.addEventListener(MUDOU, mudou);
  window.addEventListener("storage", mudou);
  return () => {
    window.removeEventListener(MUDOU, mudou);
    window.removeEventListener("storage", mudou);
  };
}

function ler(chave: string): string | null {
  try {
    return cartaoValido(localStorage.getItem(chave), Date.now());
  } catch {
    return null; // sem armazenamento no aparelho
  }
}

/** A foto ou o print em JPEG, sobre branco (print transparente ficaria preto). */
async function emJpeg(arquivo: File): Promise<string> {
  const foto = await createImageBitmap(arquivo);
  const { largura, altura } = tamanhoDoCartao(foto.width, foto.height);
  const tela = document.createElement("canvas");
  tela.width = largura;
  tela.height = altura;
  const c = tela.getContext("2d");
  if (!c) throw new Error("sem canvas");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, largura, altura);
  c.drawImage(foto, 0, 0, largura, altura);
  foto.close();
  return tela.toDataURL("image/jpeg", 0.9);
}

/**
 * Guarda a imagem do cartão de embarque deste trecho no aparelho e a abre grande. Nada vai
 * ao servidor. A página sem internet (src/app/offline/route.ts) lê a mesma chave.
 */
export function CartaoDeEmbarque({
  flightId,
  apaga,
  principal = false,
}: {
  flightId: string;
  /** Instante, em ms, em que a imagem some do aparelho. */
  apaga: number;
  /** Com o check-in feito, abrir o cartão é o botão cheio da tela. */
  principal?: boolean;
}) {
  const chave = chaveDoCartao(flightId);
  const imagem = useSyncExternalStore(
    ouvir,
    () => ler(chave),
    () => null,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const escolher = useRef<HTMLInputElement>(null);
  const aberto = useRef<HTMLDialogElement>(null);
  const titulo = useId();

  async function guardar(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = ""; // escolher a mesma imagem de novo também conta
    if (!arquivo) return;
    setErro(null);
    setGuardando(true);
    let nova: string | null = null;
    try {
      nova = await emJpeg(arquivo);
    } catch {
      setErro("Não consegui abrir esta imagem. Escolha uma foto ou um print.");
    }
    if (nova) {
      try {
        const cartao: CartaoGuardado = { imagem: nova, apaga };
        localStorage.setItem(chave, JSON.stringify(cartao));
      } catch {
        setErro("Não coube neste aparelho. Deixe o cartão também na galeria.");
      }
    }
    setGuardando(false);
    window.dispatchEvent(new Event(MUDOU));
  }

  function apagar() {
    aberto.current?.close();
    try {
      localStorage.removeItem(chave);
    } catch {
      // sem armazenamento, não há o que apagar
    }
    window.dispatchEvent(new Event(MUDOU));
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <input
        ref={escolher}
        type="file"
        accept="image/*"
        onChange={guardar}
        aria-label="Imagem do cartão de embarque"
        className="sr-only"
        tabIndex={-1}
      />
      {imagem ? (
        <button
          type="button"
          onClick={() => aberto.current?.showModal()}
          className={principal ? button.primary : button.secondary}
        >
          Abrir cartão de embarque
        </button>
      ) : (
        <button
          type="button"
          onClick={() => escolher.current?.click()}
          disabled={guardando}
          className={button.secondary}
        >
          {guardando ? "Guardando…" : "Guardar cartão de embarque"}
        </button>
      )}
      {imagem ? null : (
        <p className="text-apagado text-sm">
          Uma foto ou um print. Fica só neste aparelho e abre sem internet.
        </p>
      )}
      <p role="alert" className="text-erro text-sm empty:hidden">
        {erro}
      </p>
      {imagem ? (
        <dialog
          ref={aberto}
          aria-labelledby={titulo}
          className="bg-superficie text-texto-forte m-0 h-dvh max-h-none w-screen max-w-none"
        >
          <div className="flex min-h-full flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 id={titulo} className="font-placa text-xl font-semibold">
                Cartão de embarque
              </h2>
              <button
                type="button"
                onClick={() => aberto.current?.close()}
                className={button.secondary}
              >
                Fechar
              </button>
            </div>
            {/* Imagem do próprio aparelho: não há o que o otimizador do Next baixar. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imagem}
              alt="Cartão de embarque que você guardou"
              className="mx-auto w-full max-w-lg"
            />
            <div className="flex flex-wrap gap-x-6">
              <button
                type="button"
                onClick={() => escolher.current?.click()}
                className={acaoDeLinha}
              >
                Trocar imagem
              </button>
              <button type="button" onClick={apagar} className={acaoDePerigo}>
                Apagar
              </button>
            </div>
            <p className="text-apagado text-sm">Some sozinho no dia seguinte ao voo.</p>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
