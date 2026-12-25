import { lista } from "@/components/ui";

/**
 * Esqueleto enquanto a tela carrega: o título, o bloco principal e linhas
 * com fio, nas cores com nome. O pulso só aparece para quem não pediu menos movimento.
 */
export default function Loading() {
  return (
    <div
      className="flex flex-col gap-4 motion-safe:animate-pulse"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Carregando…</span>
      <div className="bg-fundo-sutil h-8 w-40 rounded-lg" />
      <div className="bg-superficie h-80 rounded-3xl" />
      <div className={lista}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-3">
            <div className="bg-fundo-sutil h-4 w-16 rounded-sm" />
            <div className="bg-fundo-sutil h-6 w-14 rounded-sm" />
            <div className="bg-fundo-sutil h-4 flex-1 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}
