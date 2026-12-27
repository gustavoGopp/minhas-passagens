"use client";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { acaoDePerigo, acaoDeLinha, button } from "@/components/ui";
import {
  cartaoValido,
  chaveDoCartao,
  tamanhoDoCartao,
  type CartaoDoTrecho,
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
    return cartaoValido(localStorage.getItem(chave), Date.now())?.imagem ?? null;
  } catch {
    return null; // sem armazenamento no aparelho
  }
}

/** Cabem vários no aparelho (o navegador dá uns 5 MB ao app inteiro). */
const MAIOR_IMAGEM = 900_000;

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
  let imagem = "";
  for (const qualidade of [0.9, 0.7, 0.5]) {
    imagem = tela.toDataURL("image/jpeg", qualidade);
    if (imagem.length <= MAIOR_IMAGEM) break;
  }
  return imagem;
}

/**
 * Guarda a imagem do cartão de embarque deste trecho no aparelho e a abre grande. Nada vai
 * ao servidor. A página sem internet (src/app/offline/route.ts) lê a mesma chave.
 */
export function CartaoDeEmbarque({
  trecho: { flightId, apaga, rotulo, varios },
  principal = false,
  soGuardado = false,
}: {
  trecho: CartaoDoTrecho;
  /** Com o check-in feito, abrir o cartão é o botão cheio da tela. */
  principal?: boolean;
  /** Só aparece se já houver cartão guardado. */
  soGuardado?: boolean;
}) {
  const chave = chaveDoCartao(flightId);
  const qual = varios ? `: ${rotulo}` : "";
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

  // O voo mudou de dia depois de guardado: a imagem segue a data nova.
  useEffect(() => {
    try {
      const c = cartaoValido(localStorage.getItem(chave), Date.now());
      if (!c || (c.apaga === apaga && c.rotulo === rotulo)) return;
      localStorage.setItem(chave, JSON.stringify({ ...c, apaga, rotulo }));
    } catch {
      // sem armazenamento, não há cartão para acertar
    }
  }, [chave, apaga, rotulo]);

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
      setErro("Não consegui abrir esta imagem. Tente um print da tela do cartão.");
    }
    if (nova) {
      try {
        const cartao: CartaoGuardado = { imagem: nova, apaga, rotulo };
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

  if (soGuardado && !imagem) return null;
  const problema = (
    <p role="alert" className="text-erro text-sm empty:hidden">
      {erro}
    </p>
  );
  return (
    <div className="flex flex-col items-start gap-1">
      <input
        ref={escolher}
        type="file"
        accept="image/*"
        onChange={guardar}
        aria-label={`Imagem do cartão de embarque${qual}`}
        className="sr-only"
        tabIndex={-1}
      />
      {imagem ? (
        <button
          type="button"
          onClick={() => aberto.current?.showModal()}
          className={principal ? button.primary : button.secondary}
        >
          Abrir cartão de embarque{qual}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => escolher.current?.click()}
          disabled={guardando}
          className={button.secondary}
        >
          {guardando ? "Guardando…" : `Guardar cartão de embarque${qual}`}
        </button>
      )}
      {imagem ? null : (
        <p className="text-apagado text-sm">
          Uma foto ou um print. Fica só neste aparelho e abre sem internet.
        </p>
      )}
      {imagem ? null : problema}
      {imagem ? (
        <dialog
          ref={aberto}
          aria-labelledby={titulo}
          className="bg-superficie text-texto-forte m-0 h-dvh max-h-none w-screen max-w-none"
        >
          <div className="flex min-h-full flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 id={titulo} className="font-placa text-xl font-semibold">
                Cartão de embarque{qual}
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
                disabled={guardando}
                className={acaoDeLinha}
              >
                {guardando ? "Guardando…" : "Trocar imagem"}
              </button>
              <button type="button" onClick={apagar} className={acaoDePerigo}>
                Apagar
              </button>
            </div>
            {problema}
            <p className="text-apagado text-sm">Some sozinho no dia seguinte ao voo.</p>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
