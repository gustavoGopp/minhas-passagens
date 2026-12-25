import { faixasDoSilencio } from "@/lib/conta/resumos";

/**
 * As 24 horas do dia numa faixa: o céu claro é quando os avisos chegam; o escuro, quando
 * esperam. É só desenho: as horas estão escritas ao lado, e o leitor de tela pula.
 */
export function BarraDoDia({ inicio, fim }: { inicio: string; fim: string }) {
  return (
    <div aria-hidden className="flex flex-col gap-1">
      <div className="bg-ceu-fundo relative h-7 overflow-hidden rounded-full">
        {faixasDoSilencio(inicio, fim).map((f) => (
          <span
            key={f.inicio}
            data-silencio
            className="bg-ceu absolute inset-y-0"
            style={{ left: `${f.inicio * 100}%`, width: `${(f.fim - f.inicio) * 100}%` }}
          />
        ))}
      </div>
      <div className="text-apagado flex justify-between text-xs tabular-nums">
        {["0h", "6h", "12h", "18h", "24h"].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </div>
  );
}
