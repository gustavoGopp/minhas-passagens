"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { advanceScanAction, type ProgressState } from "./actions";

const LABEL: Record<string, string> = {
  listing: "Procurando e-mails de viagem no Gmail…",
  filtering: "Separando o que parece passagem (sem IA)…",
  processing: "Lendo as passagens com IA…",
};

const ESPERA_MS = 5_000;

/** Mantém a varredura andando enquanto a tela está aberta (o agendador continua se fechar). */
export function ScanRunner({ initial }: { initial: string }) {
  const router = useRouter();
  const [p, setP] = useState<ProgressState>({ status: initial, total: 0, done: 0 });
  const running = useRef(true);

  useEffect(() => {
    running.current = true;
    (async () => {
      let errors = 0;
      let parado = false;
      let antes: ProgressState = { status: "", total: 0, done: 0 };
      while (running.current) {
        // Nada andou (teto do dia, outra rodada terminando): não insiste sem parar.
        if (parado) await new Promise((ok) => setTimeout(ok, ESPERA_MS));
        if (!running.current) break;
        const r = await advanceScanAction().catch(() => null);
        if (!r) {
          if (++errors > 3) break;
          continue;
        }
        parado = r.status === antes.status && r.done === antes.done;
        antes = r;
        setP(r);
        if (!["listing", "filtering", "processing"].includes(r.status)) {
          router.refresh();
          break;
        }
      }
    })();
    return () => {
      running.current = false;
    };
  }, [router]);

  return (
    <div className="flex w-full flex-col gap-2" aria-live="polite">
      <p className="text-texto-forte font-medium">{LABEL[p.status] ?? "Atualizando…"}</p>
      {p.total ? (
        <>
          <progress className="accent-marca w-full" max={p.total} value={p.done} />
          <p className="text-apagado text-sm tabular-nums">
            {p.done} de {p.total} e-mails
          </p>
        </>
      ) : null}
      {p.error ? <p className="text-erro">{p.error}</p> : null}
      <p className="text-apagado text-sm">
        Pode fechar esta tela: a varredura continua sozinha a cada 5 minutos.
      </p>
    </div>
  );
}
