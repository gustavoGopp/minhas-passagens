import type { ReactNode } from "react";

/** Desenhos dos ícones do menu e de Ajustes (traço de 24 × 24). */
export const ICONE = {
  passagens:
    "M21 12.5c0-.7-.6-1.2-1.5-1.2h-4.8L10.2 4H8.5l2.3 7.3H6.4L4.8 9.2H3.4l1 3.3-1 3.3h1.4l1.6-2.1h4.4L8.5 21h1.7l4.5-7.3h4.8c.9 0 1.5-.5 1.5-1.2z",
  creditos:
    "M3.5 9V7a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v2a3 3 0 0 0 0 6v2a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-2a3 3 0 0 0 0-6zM14.5 6v12",
  dinheiro: "M4 7.5h16v11H4zM4 7.5l11-3.5v3.5M16 13h.01",
  ajustes:
    "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  onibus: "M6 4h12v13H6zM6 11h12M8.5 17v2.5M15.5 17v2.5M8.5 14h.01M15.5 14h.01",
  certo: "M5 12.5l4.5 4.5L19 7.5",
  notificacoes: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4",
  perfil: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  integracoes:
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  calendario: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  exportar: "M12 4v10M8 10.5l4 4 4-4M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3",
  pessoas:
    "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 5.5",
  sair: "M14 4.5H6.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H14M10 12h10M16.5 8.5 20 12l-3.5 3.5",
  feriado: "M5 21V4M5 4h12l-2 4 2 4H5",
  lua: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  telegram: "M21 4 3 11l6 2.5M21 4l-3 16-9-6.5M21 4 9 13.5V19l3-3.2",
  celular: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
  email: "M3.5 6h17v12h-17zM3.5 7l8.5 6 8.5-6",
  chave:
    "M14.5 14a5 5 0 1 0-4.6-3.1L4 16.8V20h3.2v-2.3h2.3v-2.3h1.3l.9-.9a5 5 0 0 0 2.8-.5zM15.8 8.2h.01",
  ia: "M12 3.5 14 10l6.5 2-6.5 2-2 6.5-2-6.5-6.5-2 6.5-2z",
  problema: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
} as const;

export function Icone({ d, className = "text-apagado" }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/** O fundo redondo do ícone de uma linha. */
export function Redondo({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ceu-fundo flex h-9 w-9 items-center justify-center rounded-full">
      {children}
    </span>
  );
}
