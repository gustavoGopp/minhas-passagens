"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { textoGuardado } from "@/lib/dia-do-voo/capa";

const MAIOR_ESPERA_MS = 2 ** 31 - 1;
const DAQUI_A_POUCO_MS = 30_000;

/** A pessoa está escrevendo: trocar a tela agora atrapalharia. */
const escrevendo = () => {
  const alvo = document.activeElement;
  return alvo instanceof HTMLInputElement && alvo.value !== "";
};

/**
 * Atualiza o Início no instante em que ele muda sozinho (meia-noite, saída, chegada), e ao
 * voltar para o app se esse instante já passou: o celular para os relógios em segundo plano.
 * `agora` é a hora do servidor: um relógio adiantado no aparelho não adianta a tela.
 */
export function Virada({ em, agora }: { em: number | null; agora: number }) {
  const router = useRouter();
  /** Quando esta resposta do servidor chegou, no relógio do aparelho. */
  const chegou = useRef({ agora: 0, aqui: 0 });
  useEffect(() => {
    if (chegou.current.agora !== agora) chegou.current = { agora, aqui: Date.now() };
    if (em === null) return;
    let relogio: ReturnType<typeof setTimeout>;
    let espera = DAQUI_A_POUCO_MS;
    const conferir = () => {
      clearTimeout(relogio);
      const falta = em - agora - (Date.now() - chegou.current.aqui);
      if (falta > 0) {
        relogio = setTimeout(conferir, Math.min(falta, MAIOR_ESPERA_MS));
        return;
      }
      if (document.visibilityState !== "visible") return;
      if (!escrevendo()) {
        if (navigator.onLine) router.refresh();
        // Sem internet, a página guardada segue as mesmas viradas.
        else if (navigator.serviceWorker?.controller) location.reload();
      }
      // Se a resposta não vier, ou a pessoa estiver escrevendo, tenta de novo, cada vez mais longe.
      relogio = setTimeout(conferir, espera);
      espera *= 2;
    };
    conferir();
    document.addEventListener("visibilitychange", conferir);
    return () => {
      clearTimeout(relogio);
      document.removeEventListener("visibilitychange", conferir);
    };
  }, [em, agora, router]);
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
