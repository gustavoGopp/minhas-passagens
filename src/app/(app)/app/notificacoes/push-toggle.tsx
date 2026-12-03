"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { z } from "zod";
import { acaoDeLinha, button, Estado } from "@/components/ui";
import { removePushSubscriptionAction, savePushSubscriptionAction } from "./actions";

const chaveSchema = z.object({ key: z.string().min(1) });

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Status = "checking" | "unsupported" | "needs-install" | "off" | "on" | "denied" | "error";

/**
 * Notificação neste aparelho. Ligar já marca o canal (a caixa e o botão são um passo
 * só); a página se atualiza para a caixa e o aviso do topo mudarem junto.
 * `configurado`: a instalação tem a chave de push; sem ela, não há o que ligar.
 */
export function PushToggle({ configurado }: { configurado: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!configurado) return;
    void (async () => {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
        const standalone = window.matchMedia("(display-mode: standalone)").matches;
        setStatus(ios && !standalone ? "needs-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setStatus("denied");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const sub = await reg.pushManager.getSubscription();
      setStatus(sub ? "on" : "off");
    })().catch(() => setStatus("error"));
  }, [configurado]);

  async function enable() {
    setBusy(true);
    try {
      const res = await fetch("/api/push/key");
      if (!res.ok) throw new Error("sem chave");
      const { key } = chaveSchema.parse(await res.json());
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      const salvo = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
      if (!salvo.ok) throw new Error("não salvou");
      setStatus("on");
      router.refresh();
    } catch {
      setStatus(Notification.permission === "denied" ? "denied" : "error");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await removePushSubscriptionAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setStatus("off");
    setBusy(false);
    router.refresh();
  }

  const texto: Record<Status, { tom: "ok" | "neutro" | "problema"; palavra: string }> = {
    checking: { tom: "neutro", palavra: "Verificando…" },
    unsupported: { tom: "neutro", palavra: "Este navegador não recebe notificações." },
    "needs-install": {
      tom: "neutro",
      palavra:
        "No iPhone: toque em Compartilhar › Adicionar à Tela de Início, abra o app por lá e volte aqui.",
    },
    off: { tom: "neutro", palavra: "Desligado neste aparelho" },
    on: { tom: "ok", palavra: "Ligado neste aparelho" },
    denied: {
      tom: "problema",
      palavra:
        "Permissão negada neste aparelho. Libere as notificações deste site nas configurações do navegador.",
    },
    error: { tom: "problema", palavra: "Não foi possível ligar agora. Tente de novo." },
  };

  if (!configurado) return <Estado tom="neutro">Não configurado nesta instalação</Estado>;

  return (
    <div className="flex flex-col items-start gap-1">
      <Estado tom={texto[status].tom}>{texto[status].palavra}</Estado>
      {status === "off" || status === "error" ? (
        <button
          onClick={enable}
          disabled={busy}
          className={`${button.secondary} mt-1 disabled:opacity-60`}
        >
          {busy ? "Ligando…" : "Ligar neste aparelho"}
        </button>
      ) : null}
      {status === "on" ? (
        <button onClick={disable} disabled={busy} className={acaoDeLinha}>
          Desligar neste aparelho
        </button>
      ) : null}
    </div>
  );
}
