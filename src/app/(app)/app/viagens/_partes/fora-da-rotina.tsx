import { Abridor, lista, SectionTitle } from "@/components/ui";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import type { FlightRow } from "@/lib/trips/draft";
import type { MonitorNaTela } from "../../monitor/_lista/dados";
import { LinhaDeMonitor } from "../../monitor/_lista/linha-de-monitor";

const SITUACAO: Record<string, string> = { cancelled: "Cancelada", rebooked: "Remarcada" };

/**
 * O que não é a ida nem a volta de uma semana: outras viagens marcadas e os preços que a
 * pessoa pediu para olhar. O que está parado ou cancelado fica recolhido.
 */
export function ForaDaRotina({
  viagens,
  monitores,
}: {
  viagens: { f: FlightRow; status: string }[];
  monitores: MonitorNaTela[];
}) {
  const ligados = monitores.filter((m) => m.active);
  const parados = monitores.filter((m) => !m.active);
  const valem = viagens.filter((v) => !SITUACAO[v.status]);
  const naoValem = viagens.filter((v) => SITUACAO[v.status]);
  const guardados = parados.length + naoValem.length;
  if (!viagens.length && !monitores.length) return null;
  return (
    <section aria-labelledby="fora" className="flex flex-col gap-2">
      <SectionTitle id="fora">Fora da rotina</SectionTitle>
      {valem.length || ligados.length ? (
        <ul className={lista}>
          {valem.map(({ f }) => (
            <li key={f.id}>
              <LinhaDeViagem
                f={f}
                companhia
                nota={f.sem_uso ? <span className="text-texto-medio">Não vou usar</span> : null}
              />
            </li>
          ))}
          {ligados.map((m) => (
            <LinhaDeMonitor key={m.id} {...m} />
          ))}
        </ul>
      ) : null}
      {guardados ? (
        <details className="group">
          <Abridor>Ver {guardados === 1 ? "1 parada" : `${guardados} paradas`}</Abridor>
          <ul className={`${lista} mt-1`}>
            {naoValem.map(({ f, status }) => (
              <li key={f.id}>
                <LinhaDeViagem
                  f={f}
                  companhia
                  compacta
                  nota={<span className="text-texto-medio">{SITUACAO[status]}</span>}
                />
              </li>
            ))}
            {parados.map((m) => (
              <LinhaDeMonitor key={m.id} {...m} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
