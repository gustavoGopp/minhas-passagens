"use client";
import { useEffect } from "react";
import { PREFIXO_DO_CARTAO, vencidos } from "@/lib/cartao-de-embarque";
import { OFFLINE_KEY, type OfflineSnapshot } from "@/lib/offline";

/**
 * Registra o service worker e guarda no aparelho os próximos voos, para o app
 * abrir sem internet (no aeroporto). Nada vai ao servidor; falhas são ignoradas
 * (navegação privada, armazenamento cheio).
 */
export function OfflineSync({ snapshot }: { snapshot: OfflineSnapshot | null }) {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
  }, []);
  useEffect(() => {
    if (!snapshot) return;
    try {
      localStorage.setItem(OFFLINE_KEY, JSON.stringify(snapshot));
    } catch {
      // sem armazenamento: o app só não abre offline
    }
  }, [snapshot]);
  return null;
}

/** Tira do aparelho os cartões de embarque vencidos, ao abrir qualquer tela e ao voltar ao app. */
export function LimpaCartoes() {
  useEffect(() => {
    const limpar = () => {
      try {
        for (const k of vencidos(Object.entries(localStorage), Date.now()))
          localStorage.removeItem(k);
      } catch {
        // sem armazenamento, não há cartão vencido
      }
    };
    limpar();
    document.addEventListener("visibilitychange", limpar);
    return () => document.removeEventListener("visibilitychange", limpar);
  }, []);
  return null;
}

/** Apaga do aparelho os voos e os cartões de embarque guardados (ao sair ou apagar a conta). */
export function clearOfflineData() {
  try {
    localStorage.removeItem(OFFLINE_KEY);
    for (const k of Object.keys(localStorage))
      if (k.startsWith(PREFIXO_DO_CARTAO)) localStorage.removeItem(k);
  } catch {
    // nada a fazer
  }
}
