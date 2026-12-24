import type { CSSProperties } from "react";
import { CENAS, LUZES } from "@/lib/dia-do-voo/ceu";
import type { VooDoDia } from "@/lib/dia-do-voo/capa";

/**
 * O céu da hora da saída, na cidade de onde se sai (`src/lib/dia-do-voo/ceu.ts`). É só
 * desenho: o leitor de tela pula. O HTML é texto fixo do app, sem nenhum dado da pessoa.
 */
export function Ceu({ ceu, className = "" }: { ceu: VooDoDia["ceu"]; className?: string }) {
  const cores = Object.entries(LUZES[ceu.luz]).map(([nome, cor]) => [`--${nome}`, cor]);
  const style = {
    ...Object.fromEntries(cores),
    "--sol-x": `${ceu.x}px`,
    "--sol-y": `${ceu.y}px`,
  } as CSSProperties;
  return (
    <div
      aria-hidden
      data-luz={ceu.luz}
      style={style}
      className={className}
      dangerouslySetInnerHTML={{ __html: CENAS[ceu.cena] }}
    />
  );
}
