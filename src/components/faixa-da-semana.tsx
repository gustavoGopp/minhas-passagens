import { estadia, faixasDe, type Faixa } from "@/lib/rotina/tela";
import type { WeeklySlot } from "@/lib/prices/types";

const lugar = ({ inicio, fim }: Faixa) => ({
  left: `${inicio * 100}%`,
  width: `${(fim - inicio) * 100}%`,
});

/**
 * A semana inteira numa faixa, de domingo a sábado: em azul cheio, quando dá para ir e para
 * voltar; em azul claro, o tempo na outra cidade. Só desenho: as palavras dizem o mesmo.
 */
export function FaixaDaSemana({
  ida,
  volta,
  cidade,
}: {
  ida: WeeklySlot[];
  volta: WeeklySlot[];
  /** Onde a pessoa fica entre a ida e a volta. */
  cidade: string;
}) {
  const [daIda, daVolta] = [faixasDe(ida), faixasDe(volta)];
  const fora = estadia(daIda, daVolta);
  return (
    <div aria-hidden className="flex flex-col gap-1.5">
      <div className="text-texto-medio relative h-5 text-sm font-medium">
        {daIda[0] ? <Nome em={daIda[0].inicio}>Ida</Nome> : null}
        {daVolta[0] ? <Nome em={daVolta[0].inicio}>Volta</Nome> : null}
      </div>
      <div className="bg-fundo-sutil relative h-11 overflow-hidden rounded-xl">
        {fora ? (
          <span
            className="bg-ceu-fundo font-placa text-ceu absolute inset-y-0 flex items-center justify-center overflow-hidden text-sm font-semibold whitespace-nowrap"
            style={lugar(fora)}
          >
            {cidade}
          </span>
        ) : null}
        {[...daIda, ...daVolta].map((f, i) => (
          <span key={i} className="bg-ceu absolute inset-y-0" style={lugar(f)} />
        ))}
      </div>
      <div className="text-apagado grid grid-cols-7 text-center text-xs">
        {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
    </div>
  );
}

/** Perto do fim da semana, o nome encosta na direita em vez de sair da tela. */
function Nome({ em, children }: { em: number; children: string }) {
  return (
    <span className="absolute" style={em > 0.85 ? { right: 0 } : { left: `${em * 100}%` }}>
      {children}
    </span>
  );
}
