import type { Conselho } from "@/lib/semanas/conselho";
import { Icone, ICONE } from "./icones";

/** "Vá de ônibus. Faltam 12 dias e…": o que fazer com o trecho que falta, e por quê. */
export function ConselhoDoTrecho({
  conselho: { tipo, titulo, detalhe },
}: {
  conselho: Pick<Conselho, "tipo" | "titulo" | "detalhe">;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <p
        className={`font-placa flex items-center gap-2 text-2xl leading-tight font-bold ${
          tipo === "comprar" ? "text-sucesso" : "text-texto-forte"
        }`}
      >
        {tipo === "onibus" ? <Icone d={ICONE.onibus} /> : null}
        {titulo}.
      </p>
      {detalhe ? <p className="text-texto-medio">{detalhe}</p> : null}
    </div>
  );
}
