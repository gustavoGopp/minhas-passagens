import { PendingButton } from "@/components/pending-button";
import { Abridor, acaoDeResposta } from "@/components/ui";
import { conselhosDoNaoUso } from "@/lib/protecao/nao-uso";
import type { FlightRow } from "@/lib/trips/draft";
import type { SemUso } from "@/lib/trips/sem-uso";
import { semUsoAction } from "../actions";

function Botao({ id, como, children }: { id: string; como: SemUso | ""; children: string }) {
  return (
    <form action={semUsoAction}>
      <input type="hidden" name="flight_id" value={id} />
      <input type="hidden" name="sem_uso" value={como} />
      <PendingButton pendingLabel="Marcando…" className={acaoDeResposta}>
        {children}
      </PendingButton>
    </form>
  );
}

const DE_CADA = {
  nao_viajo:
    "Continua guardada e nos gastos. Não lembro do check-in, não aviso preço e não cobro este trecho.",
  outro_jeito:
    "Continua guardada e nos gastos. Você vai de outro jeito: o trecho voltou para o que falta comprar.",
} satisfies Record<SemUso, string>;

/** "Não vou usar" (dois jeitos) num trecho que ainda não saiu, ou o que isso quer dizer. */
export function NaoVouUsar({
  f,
  daPassagem,
  now,
}: {
  f: FlightRow;
  daPassagem: FlightRow[];
  now: string;
}) {
  const jaSaiu = Date.parse(f.departs_at) <= Date.parse(now);
  if (f.sem_uso)
    return (
      <div className="flex flex-col gap-1">
        <p className="text-texto-forte font-semibold">Não vou usar</p>
        <p className="text-texto-medio text-sm">{DE_CADA[f.sem_uso]}</p>
        {conselhosDoNaoUso({ f, daPassagem, now }).map((t) => (
          <p key={t} className="text-texto-forte text-sm">
            {t}
          </p>
        ))}
        {jaSaiu ? null : (
          <Botao id={f.id} como="">
            Vou usar, sim
          </Botao>
        )}
      </div>
    );
  if (jaSaiu) return null;
  return (
    <details className="group">
      <Abridor>Não vou usar</Abridor>
      <div className="flex flex-wrap gap-x-6">
        <Botao id={f.id} como="nao_viajo">
          Não viajo
        </Botao>
        <Botao id={f.id} como="outro_jeito">
          Vou de outro jeito
        </Botao>
      </div>
    </details>
  );
}
