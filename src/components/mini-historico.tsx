/**
 * O preço nas últimas checagens, em miniatura, com o alvo tracejado: mostra de relance se
 * está caindo e se está perto do alvo. É apoio para o olho; o preço, o alvo e a situação
 * estão escritos ao lado, e o leitor de tela pula.
 */
export function MiniHistorico({
  cents,
  alvo,
  baixo = false,
}: {
  cents: number[];
  alvo: number;
  /** Metade da altura, para caber numa linha curta. */
  baixo?: boolean;
}) {
  if (cents.length < 2) return null;
  const W = 300;
  const H = 44;
  const lo = Math.min(...cents, alvo);
  const hi = Math.max(...cents, alvo);
  const x = (i: number) => (i / (cents.length - 1)) * W;
  const y = (c: number) => 5 + (1 - (c - lo) / Math.max(1, hi - lo)) * (H - 10);
  const linha = cents.map((c, i) => `${x(i).toFixed(1)},${y(c).toFixed(1)}`).join("L");
  return (
    <span
      aria-hidden
      data-mini-historico
      className={`relative mr-1.5 block ${baixo ? "h-7" : "h-11"}`}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full">
        <path d={`M${linha}L${W},${H}L0,${H}Z`} className="fill-ceu-fundo" />
        <path
          d={`M0,${y(alvo)}H${W}`}
          className="stroke-sucesso"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={`M${linha}`}
          fill="none"
          className="stroke-ceu-medio"
          strokeWidth={2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className={`bg-ceu ring-superficie absolute -translate-y-1/2 rounded-full ring-2 ${baixo ? "-right-1 h-2 w-2" : "-right-1.5 h-3 w-3"}`}
        style={{ top: `${(y(cents[cents.length - 1]) / H) * 100}%` }}
      />
    </span>
  );
}
