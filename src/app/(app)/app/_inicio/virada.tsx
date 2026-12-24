"use client";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { textoGuardado } from "@/lib/dia-do-voo/capa";

const MAIOR_ESPERA_MS = 2 ** 31 - 1;
const DAQUI_A_POUCO_MS = 30_000;

/** A pessoa está escrevendo: trocar a tela agora apagaria a frase. */
const escrevendo = () => {
  const alvo = document.activeElement;
  return alvo instanceof HTMLInputElement && alvo.value !== "";
};

/**
 * Atualiza o Início no instante em que ele muda sozinho (meia-noite, saída, chegada), e ao
 * voltar para o app se esse instante já passou: o celular para os relógios em segundo plano.
 */
export function Virada({ em }: { em: number | null }) {
  const router = useRouter();
  useEffect(() => {
    if (em === null) return;
    let relogio: ReturnType<typeof setTimeout>;
    const conferir = () => {
      clearTimeout(relogio);
      const falta = em - Date.now();
      if (falta > 0) {
        relogio = setTimeout(conferir, Math.min(falta, MAIOR_ESPERA_MS));
        return;
      }
      if (document.visibilityState !== "visible") return;
      if (navigator.onLine && !escrevendo()) router.refresh();
      // Sem internet, a página guardada segue as mesmas viradas.
      else if (!navigator.onLine && navigator.serviceWorker?.controller) location.reload();
      // Se a resposta não vier, ou a pessoa estiver escrevendo, tenta de novo.
      relogio = setTimeout(conferir, DAQUI_A_POUCO_MS);
    };
    conferir();
    document.addEventListener("visibilitychange", conferir);
    return () => {
      clearTimeout(relogio);
      document.removeEventListener("visibilitychange", conferir);
    };
  }, [em, router]);
  return null;
}

function ouvirRede(mudou: () => void) {
  window.addEventListener("online", mudou);
  window.addEventListener("offline", mudou);
  return () => {
    window.removeEventListener("online", mudou);
    window.removeEventListener("offline", mudou);
  };
}

/** A internet caiu com a tela aberta: diz de quando é o que está nela. */
export function SemInternet({ salvoEm }: { salvoEm: number }) {
  const aviso = useSyncExternalStore(
    ouvirRede,
    () => (navigator.onLine ? null : textoGuardado(salvoEm, Date.now())),
    () => null,
  );
  return (
    <p role="status" className="text-texto-forte font-semibold empty:hidden">
      {aviso}
    </p>
  );
}
