import type { ReactNode } from "react";
import type { TimeWindow } from "@/lib/prices/types";

/** Campo com 16 px de letra (no iPhone, menos que isso dá zoom) e 44 px de altura. */
export const input =
  "min-h-11 w-full rounded-lg border border-linha-forte bg-superficie px-3 py-2 text-base text-texto-forte";
export const rotulo = "flex flex-col gap-1 text-sm font-medium";
/** Botão pequeno de contorno, ainda com 44 px de toque. */
export const botaoLeve =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-linha-forte px-3 text-sm text-texto-forte hover:border-texto-forte";

/** Aviso neutro com ícone: nada de âmbar (amarelo é só do que tem prazo). */
export function Aviso({ children }: { children: ReactNode }) {
  return (
    <p className="border-linha-forte bg-fundo-sutil text-texto-forte flex gap-2 rounded-lg border p-3 text-sm">
      <span aria-hidden className="font-semibold">
        ⚠
      </span>
      <span>{children}</span>
    </p>
  );
}

/** Horário de saída: dois campos lado a lado. */
export function Horario({
  janela,
  onChange,
}: {
  janela: TimeWindow;
  onChange: (j: TimeWindow) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className={rotulo}>
        Sai a partir de
        <input
          type="time"
          className={input}
          value={janela.from}
          onChange={(e) => onChange({ ...janela, from: e.target.value })}
        />
      </label>
      <label className={rotulo}>
        Sai até
        <input
          type="time"
          className={input}
          value={janela.to}
          onChange={(e) => onChange({ ...janela, to: e.target.value })}
        />
      </label>
    </div>
  );
}

/** Botão "Remover" de uma linha, com o nome do que sai para o leitor de tela. */
export function Remover({ nome, onClick }: { nome: string; onClick: () => void }) {
  return (
    <button type="button" className={botaoLeve} aria-label={`Remover ${nome}`} onClick={onClick}>
      <span aria-hidden>✕</span>
    </button>
  );
}
