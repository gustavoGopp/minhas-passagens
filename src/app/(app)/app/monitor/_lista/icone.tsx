import type { TipoDeEstado } from "@/lib/prices/lista";

/** Desenhos dos ícones (traço de 24 × 24). */
export const DESENHO = {
  ok: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16.2 9.5",
  relogio: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  pausa: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 9v6M14 9v6",
  problema: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
  tendencia: "M3 17l6-6 4 4 8-8M15 7h6v6",
  calendario: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  lupa: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.2 16.2 21 21",
  vazio: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8",
} as const;

export function Icone({
  desenho,
  className = "text-apagado",
}: {
  desenho: keyof typeof DESENHO;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${/\bh-/.test(className) ? "" : "h-5 w-5"} ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={DESENHO[desenho]} />
    </svg>
  );
}

/** Ícone e cor de cada situação. Verde só no alvo; vermelho só quando a checagem falhou. */
export const ESTADO: Record<
  TipoDeEstado,
  { desenho: keyof typeof DESENHO; icone: string; palavra: string }
> = {
  alvo: { desenho: "ok", icone: "text-sucesso", palavra: "text-sucesso font-semibold" },
  perto: { desenho: "tendencia", icone: "text-apagado", palavra: "text-texto-forte font-medium" },
  acima: { desenho: "tendencia", icone: "text-apagado", palavra: "text-texto-medio" },
  "sem-preco": { desenho: "vazio", icone: "text-apagado", palavra: "text-texto-medio" },
  "sem-checagem": { desenho: "relogio", icone: "text-apagado", palavra: "text-texto-medio" },
  pausado: { desenho: "pausa", icone: "text-apagado", palavra: "text-texto-medio" },
  "ja-partiram": { desenho: "vazio", icone: "text-apagado", palavra: "text-texto-medio" },
  "ja-passou": { desenho: "calendario", icone: "text-apagado", palavra: "text-texto-medio" },
  "sem-datas": { desenho: "calendario", icone: "text-apagado", palavra: "text-texto-medio" },
  "sem-chave": { desenho: "problema", icone: "text-texto-forte", palavra: "text-texto-forte" },
  falhou: { desenho: "problema", icone: "text-erro", palavra: "text-erro font-semibold" },
};
