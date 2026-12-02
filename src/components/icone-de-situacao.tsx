import type { TipoDeSituacao } from "@/lib/integrations/situacao";

/** Ícone de situação: verde só para o que está ligado; o resto, neutro (A3, regra 6). */
const DESENHO: Record<TipoDeSituacao, { d: string; cor: string }> = {
  ligada: {
    d: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16.2 9.5",
    cor: "text-sucesso",
  },
  validar: { d: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1", cor: "text-texto-forte" },
  nenhuma: { d: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8", cor: "text-apagado" },
};

export function IconeDeSituacao({ tipo }: { tipo: TipoDeSituacao }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${DESENHO[tipo].cor}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={DESENHO[tipo].d} />
    </svg>
  );
}

/** Ícone e palavra lado a lado; a palavra em verde só quando ligada. */
export function Situacao({ tipo, texto }: { tipo: TipoDeSituacao; texto: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <IconeDeSituacao tipo={tipo} />
      <span className={tipo === "ligada" ? "text-sucesso font-medium" : "text-texto-medio"}>
        {texto}
      </span>
    </span>
  );
}
