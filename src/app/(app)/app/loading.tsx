/**
 * Esqueleto enquanto a tela carrega (visual A3): o título, o bloco principal e linhas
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
      <div className="border-linha bg-superficie h-44 rounded-lg border" />
      <div className="divide-linha border-linha flex flex-col divide-y border-y">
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
