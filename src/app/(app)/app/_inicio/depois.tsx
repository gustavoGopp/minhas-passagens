import Link from "next/link";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import { SectionTitle, acaoDeLinha } from "@/components/ui";
import type { FlightRow } from "@/lib/trips/draft";

/** "Depois": as próximas viagens depois da primeira, uma linha cada, e o caminho para todas. */
export function Depois({
  viagens,
  nota,
}: {
  viagens: FlightRow[];
  /** Nota da exceção, embaixo da linha (feriado perto). */
  nota: (f: FlightRow) => string | null;
}) {
  return (
    <section aria-labelledby="depois" className="flex flex-col gap-2">
      <SectionTitle id="depois">Depois</SectionTitle>
      {viagens.length ? (
        <ol className="divide-linha border-linha flex flex-col divide-y border-y">
          {viagens.map((f) => (
            <li key={f.id}>
              <LinhaDeViagem f={f} nota={nota(f)} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-apagado border-linha border-y py-3 text-sm">
          Nenhuma outra viagem marcada.
        </p>
      )}
      <Link href="/app/passagens" className={`${acaoDeLinha} self-start`}>
        Ver todas as viagens <span aria-hidden>›</span>
      </Link>
    </section>
  );
}
