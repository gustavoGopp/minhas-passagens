import Link from "next/link";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import { SectionTitle } from "@/components/ui";
import type { HolidayEvent } from "@/lib/holidays";
import type { FlightRow } from "@/lib/trips/draft";
import { removeOverrideAction } from "../actions";
import { hrefDia } from "./caminhos";
import { tipoDoFeriado } from "./painel-do-dia";

const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaCurto = (iso: string) =>
  `${SEMANA_CURTA[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** As viagens do mês, uma linha cada (a agenda do mês). */
export function ViagensDoMes({ nomeDoMes, viagens }: { nomeDoMes: string; viagens: FlightRow[] }) {
  return (
    <section aria-labelledby="viagens-mes" className="flex flex-col gap-2">
      <SectionTitle id="viagens-mes">Viagens em {nomeDoMes}</SectionTitle>
      {viagens.length ? (
        <ol className="divide-linha border-linha flex flex-col divide-y border-y">
          {viagens.map((f) => (
            <li key={f.id}>
              <LinhaDeViagem f={f} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-apagado text-sm">Nenhuma viagem neste mês.</p>
      )}
    </section>
  );
}

/** Feriados e datas do mês; cada linha abre o dia. */
export function FeriadosDoMes({
  nomeDoMes,
  eventos,
  quais,
}: {
  nomeDoMes: string;
  eventos: HolidayEvent[];
  /** "Nacionais + SP + sua cidade". */
  quais: string;
}) {
  return (
    <section aria-labelledby="feriados-mes" className="flex flex-col gap-2">
      <SectionTitle id="feriados-mes">Feriados em {nomeDoMes}</SectionTitle>
      {eventos.length ? (
        <ul className="divide-linha border-linha flex flex-col divide-y border-y">
          {eventos.map((e) => (
            <li key={`${e.key}-${e.date}`}>
              <Link
                href={hrefDia(e.date)}
                scroll={false}
                className="hover:bg-fundo-sutil grid min-h-12 grid-cols-[4.25rem_minmax(0,1fr)] items-baseline gap-x-3 py-2.5 sm:grid-cols-[5rem_minmax(0,1fr)]"
              >
                <span className="text-apagado text-sm whitespace-nowrap">{diaCurto(e.date)}</span>{" "}
                <span className="flex flex-col">
                  <span className="text-texto-forte">{e.name}</span>
                  <span className="text-apagado text-sm">
                    {tipoDoFeriado(e)}
                    {e.endDate !== e.date ? ` · até ${diaCurto(e.endDate)}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-apagado text-sm">Nenhum feriado neste mês.</p>
      )}
      <p className="text-apagado text-sm">
        {quais}.{" "}
        <Link
          className="text-texto-forte inline-flex min-h-11 items-center underline underline-offset-4"
          href="/app/perfil"
        >
          Ajustar no perfil
        </Link>
      </p>
    </section>
  );
}

/** Feriados que a pessoa ocultou no ano, com o caminho de volta. */
export function Ocultados({
  ano,
  itens,
}: {
  ano: number;
  itens: { id: string; date: string; key?: string | null }[];
}) {
  if (!itens.length) return null;
  return (
    <section aria-labelledby="ocultados" className="flex flex-col gap-1">
      <h2 id="ocultados" className="text-apagado text-sm font-semibold">
        Ocultados em {ano}
      </h2>
      <ul className="flex flex-col text-sm">
        {itens.map((h) => (
          <li key={h.id} className="flex items-center justify-between gap-2">
            <span className="text-texto-medio">
              {diaCurto(h.date)}
              {h.key ? ` · ${h.key}` : ""}
            </span>
            <form action={removeOverrideAction}>
              <input type="hidden" name="id" value={h.id} />
              <button
                className="text-apagado hover:text-texto-forte min-h-11 underline underline-offset-4"
                type="submit"
              >
                Mostrar de novo
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
