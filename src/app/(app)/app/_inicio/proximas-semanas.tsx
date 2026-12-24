import Link from "next/link";
import type { ReactNode } from "react";
import { partesDaPartida } from "@/components/linha-de-viagem";
import { acaoDeLinha, Estado, SectionTitle } from "@/components/ui";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { datasOu, ddmm, quandoFoiVisto } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { Desfazer, NaoViajo } from "../semanas/nao-viajo";

/** "Próximas semanas" no Início: 4 semanas, e o caminho para as 8 e para todas as viagens. */
export function ProximasSemanas(props: { semanas: Semana[]; now: string; timeZone: string }) {
  return (
    <section aria-labelledby="semanas" className="flex flex-col gap-2">
      <SectionTitle id="semanas">Próximas semanas</SectionTitle>
      <ListaDeSemanas {...props} />
      <div className="flex flex-wrap gap-x-6">
        <Link href="/app/semanas" className={acaoDeLinha}>
          Ver 8 semanas <span aria-hidden>›</span>
        </Link>
        <Link href="/app/passagens" className={acaoDeLinha}>
          Ver todas as viagens <span aria-hidden>›</span>
        </Link>
      </div>
    </section>
  );
}

/** Uma semana por item: o período, os feriados, a ida, a volta e as outras viagens. */
export function ListaDeSemanas({
  semanas,
  now,
  timeZone,
  marcar = false,
}: {
  semanas: Semana[];
  now: string;
  timeZone: string;
  /** Mostra "Não viajo" e "Desfazer" (só na tela das 8 semanas). */
  marcar?: boolean;
}) {
  return (
    <ol className="divide-linha border-linha flex flex-col divide-y border-y">
      {semanas.map((s) => (
        <li key={s.inicio} className="flex flex-col py-2.5">
          <h3 className="text-apagado text-sm">
            {ddmm(s.inicio)} a {ddmm(s.fim)}
            {s.feriados.length ? ` · ${s.feriados.join(", ")}` : null}
          </h3>
          {(["Ida", "Volta"] as const).map((nome) => {
            const perna = nome === "Ida" ? s.ida : s.volta;
            return perna?.tipo === "sem-viagem" ? (
              <Linha
                key={nome}
                nome={nome}
                texto="Não viajo"
                lado={
                  marcar ? (
                    <Desfazer
                      marcas={perna.marcas}
                      rotulo={`a ${nome.toLowerCase()} da semana de ${ddmm(s.inicio)}`}
                    />
                  ) : null
                }
              />
            ) : (
              <LinhaDaPerna key={nome} nome={nome} perna={perna} now={now} timeZone={timeZone} />
            );
          })}
          {s.outras.map((f) => (
            <LinhaDaViagem key={f.id} nome="Outra" f={f} nota={`${f.origin} → ${f.destination}`} />
          ))}
          {marcar ? <NaoViajo semana={s} /> : null}
        </li>
      ))}
    </ol>
  );
}

const SEM_COMPRA = {
  "outro-meio": "Por outro meio",
  feriado: "Semana de feriado",
  passou: "Já passou",
} as const;

function LinhaDaPerna({
  nome,
  perna,
  now,
  timeZone,
}: {
  nome: "Ida" | "Volta";
  perna: Exclude<Perna, { tipo: "sem-viagem" }> | null;
  now: string;
  timeZone: string;
}) {
  if (!perna) return null;
  if (perna.tipo === "comprada") {
    return (
      <LinhaDaViagem
        nome={nome}
        f={perna.voo}
        nota={isBus(perna.voo.airline) ? "Ônibus" : null}
        lado={<Estado tom="ok">{perna.passou ? "Feita" : "Comprada"}</Estado>}
      />
    );
  }
  if (perna.tipo === "falta") {
    const { preco } = perna;
    return (
      <Linha
        nome={nome}
        href={`/app/monitor/${perna.monitorId}`}
        texto={`Falta, ${datasOu(perna.datas)}`}
        nota={
          preco
            ? [diaEHora(preco.date, preco.time), quandoFoiVisto(preco.vistoEm, now, timeZone)]
                .filter(Boolean)
                .join(", ")
            : "Sem preço ainda"
        }
        lado={
          preco ? (
            <span className="font-placa text-texto-forte text-lg font-semibold">
              <span className="sr-only">Menor preço: </span>
              {reaisCurtos(preco.cents)}
            </span>
          ) : null
        }
      />
    );
  }
  return <Linha nome={nome} texto={SEM_COMPRA[perna.tipo]} />;
}

/** Uma viagem já comprada: o dia e a hora, com o caminho para a passagem. */
function LinhaDaViagem({
  nome,
  f,
  nota,
  lado,
}: {
  nome: string;
  f: FlightRow;
  nota: string | null;
  lado?: ReactNode;
}) {
  const { semana, data, hora } = partesDaPartida(f);
  return (
    <Linha
      nome={nome}
      href={`/app/passagens/${f.booking_id}`}
      texto={`${semana} ${data} às ${hora}`}
      nota={nota}
      lado={lado}
    />
  );
}

const GRADE =
  "grid min-h-11 grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1.5 text-texto-forte";

function Linha({
  nome,
  href,
  texto,
  nota,
  lado,
}: {
  nome: string;
  href?: string;
  texto: string;
  nota?: string | null;
  lado?: ReactNode;
}) {
  const dentro = (
    <>
      <span className="text-apagado text-sm">{nome}</span>{" "}
      <span className="flex flex-col">
        <span className={href ? "font-placa font-semibold" : "text-apagado"}>{texto}</span>{" "}
        {nota ? <span className="text-apagado text-sm">{nota}</span> : null}
      </span>{" "}
      <span className="flex items-center gap-1.5 text-sm whitespace-nowrap">
        {lado}
        {href ? (
          <span aria-hidden className="text-apagado">
            ›
          </span>
        ) : null}
      </span>
    </>
  );
  if (!href) return <div className={GRADE}>{dentro}</div>;
  return (
    <Link href={href} className={`${GRADE} hover:bg-fundo-sutil`}>
      {dentro}
    </Link>
  );
}
