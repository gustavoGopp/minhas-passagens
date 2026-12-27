import { bloco } from "@/components/ui";
import { formatBRL } from "@/lib/trips/summary";

/**
 * Histórico do menor preço por checagem (uma série; o título da seção nomeia o
 * gráfico). Linha do alvo tracejada e rotulada, em verde (`sucesso`: no alvo). Pontos
 * cujo menor preço caiu perto de feriado ficam vazados e maiores (forma, não cor) e
 * entram numa legenda. Só cores com nome.
 * Cada ponto tem dica com data e valor; a tabela da página serve como visão em texto.
 */
export function PriceChart({
  points,
  targetCents,
  nome = "alvo",
}: {
  points: { at: string; cents: number; nearHoliday?: boolean }[];
  targetCents: number;
  /** Como a linha tracejada se chama: "teto", na rotina. */
  nome?: "alvo" | "teto";
}) {
  if (points.length < 2) {
    return (
      <p className="text-apagado text-sm">O gráfico aparece depois de duas checagens com preço.</p>
    );
  }
  // Largura parecida com a do celular: o texto do SVG fica com ~12 px de verdade.
  const W = 360;
  const H = 190;
  const pad = { l: 58, r: 10, t: 14, b: 24 };
  const values = [...points.map((p) => p.cents), targetCents];
  const lo = Math.min(...values) * 0.95;
  const hi = Math.max(...values) * 1.05;
  const t0 = Date.parse(points[0].at);
  const t1 = Date.parse(points[points.length - 1].at);
  const x = (at: string) =>
    pad.l + ((Date.parse(at) - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (c: number) => pad.t + (1 - (c - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => Math.round(v / 100) * 100);
  const d = points
    .map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(p.cents).toFixed(1)}`)
    .join(" ");
  const fmtDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const anyHoliday = points.some((p) => p.nearHoliday);

  return (
    <figure className={`${bloco} m-0 flex flex-col gap-1`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full max-w-xl"
        role="img"
        aria-label={`Menor preço por checagem, de ${formatBRL(points[0].cents)} a ${formatBRL(points[points.length - 1].cents)}`}
      >
        {/* Faixa "no alvo ou abaixo", em verde-claro. */}
        <rect
          x={pad.l}
          y={y(targetCents)}
          width={W - pad.l - pad.r}
          height={Math.max(0, H - pad.b - y(targetCents))}
          className="fill-sucesso/10"
        />
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(v)}
              y2={y(v)}
              className="stroke-linha"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={y(v) + 4}
              textAnchor="end"
              className="fill-apagado text-[12px] tabular-nums"
            >
              {formatBRL(v).replace(/,00$/, "")}
            </text>
          </g>
        ))}
        <line
          x1={pad.l}
          x2={W - pad.r}
          y1={y(targetCents)}
          y2={y(targetCents)}
          className="stroke-sucesso"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        <path
          d={d}
          fill="none"
          className="stroke-ceu-medio"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        {points.map((p) => (
          <g key={p.at}>
            <circle
              cx={x(p.at)}
              cy={y(p.cents)}
              r={p.nearHoliday ? 5.5 : 3.5}
              className={
                p.nearHoliday ? "fill-superficie stroke-ceu" : "fill-ceu stroke-superficie"
              }
              strokeWidth={p.nearHoliday ? 2.5 : 2}
            />
            {/* Alvo de toque maior que o ponto, com dica nativa. */}
            <circle cx={x(p.at)} cy={y(p.cents)} r={12} fill="transparent">
              <title>{`${fmtDay(p.at)}: ${formatBRL(p.cents)}${p.nearHoliday ? " · perto de feriado" : ""}`}</title>
            </circle>
          </g>
        ))}
        <text
          x={W - pad.r}
          y={y(targetCents) - 5}
          textAnchor="end"
          className="fill-sucesso stroke-superficie text-[12px] font-medium"
          strokeWidth={4}
          paintOrder="stroke"
        >
          {nome} {formatBRL(targetCents)}
        </text>
        <text x={pad.l} y={H - 6} className="fill-apagado text-[12px] tabular-nums">
          {fmtDay(points[0].at)}
        </text>
        <text
          x={W - pad.r}
          y={H - 6}
          textAnchor="end"
          className="fill-apagado text-[12px] tabular-nums"
        >
          {fmtDay(points[points.length - 1].at)}
        </text>
      </svg>
      {anyHoliday ? (
        <figcaption className="text-apagado flex items-center gap-1.5 text-sm">
          <svg width="14" height="14" aria-hidden="true">
            <circle cx="7" cy="7" r="5" strokeWidth={2.5} className="fill-superficie stroke-ceu" />
          </svg>
          Menor preço perto de feriado (fora da média de 30 dias)
        </figcaption>
      ) : null}
    </figure>
  );
}
