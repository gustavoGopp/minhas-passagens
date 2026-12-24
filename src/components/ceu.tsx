import type { CSSProperties } from "react";
import { CENAS, LUZES, type Ceu as DadosDoCeu } from "@/lib/dia-do-voo/ceu";
import { JANELAS, janelaDe } from "@/lib/dia-do-voo/janela";

function estiloDe(ceu: DadosDoCeu): CSSProperties {
  const cores = Object.entries(LUZES[ceu.luz]).map(([nome, cor]) => [`--${nome}`, cor]);
  return {
    ...Object.fromEntries(cores),
    "--sol-x": `${ceu.x}px`,
    "--sol-y": `${ceu.y}px`,
  } as CSSProperties;
}

/**
 * O céu da hora da saída, na cidade de onde se sai (`src/lib/dia-do-voo/ceu.ts`). É só
 * desenho: o leitor de tela pula. O HTML é texto fixo do app, sem nenhum dado da pessoa.
 * Um por tela: o desenho grande usa identificadores dentro do SVG.
 */
export function Ceu({ ceu, className = "" }: { ceu: DadosDoCeu; className?: string }) {
  return (
    <div
      aria-hidden
      data-luz={ceu.luz}
      style={estiloDe(ceu)}
      className={className}
      dangerouslySetInnerHTML={{ __html: CENAS[ceu.cena] }}
    />
  );
}

/**
 * A janela do avião (docs/DESIGN.md): uma viagem de uma lista, vista pela cidade e pela luz
 * da saída. Também é só desenho; a cidade, o dia e a hora estão sempre escritos ao lado.
 */
export function Janela({
  origem,
  hora,
  className = "h-13 w-10",
}: {
  origem: string;
  /** "07:00", no horário local do aeroporto. */
  hora: string;
  className?: string;
}) {
  const ceu = janelaDe(origem, hora);
  return (
    <span
      aria-hidden
      data-janela={ceu.luz}
      style={{
        ...estiloDe(ceu),
        backgroundImage: "linear-gradient(var(--c1), var(--c2) 55%, var(--c3) 85%)",
      }}
      className={`ring-linha block shrink-0 overflow-hidden rounded-[14px] ring-2 ring-offset-0 ${className}`}
      dangerouslySetInnerHTML={{ __html: JANELAS[ceu.cena] }}
    />
  );
}
