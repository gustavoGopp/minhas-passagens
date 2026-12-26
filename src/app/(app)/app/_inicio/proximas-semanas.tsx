import Link from "next/link";
import type { ReactNode } from "react";
import { partesDaPartida } from "@/components/linha-de-viagem";
import { Janela } from "@/components/ceu";
import { Abridor, acaoDeLinha, lista, SectionTitle } from "@/components/ui";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { datasOu, ddmm, quandoFoiVisto } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { Desfazer, NaoViajo } from "../semanas/nao-viajo";

/**
 * "Próximas semanas" no Início: 4 semanas, e o caminho para as 8 e para todas as viagens.
 * Com a frase no alto (`recolhida`), a lista espera atrás de "Ver as próximas semanas".
 */
export function ProximasSemanas({
  recolhida,
  ...props
}: {
  semanas: Semana[];
  now: string;
  timeZone: string;
  recolhida: boolean;
}) {
  if (recolhida)
    return (
      <section aria-label="Próximas semanas">
        <details className="group">
          <Abridor>Ver as próximas semanas</Abridor>
          <div className="flex flex-col gap-2 pt-1">
            <Semanas {...props} />
          </div>
        </details>
      </section>
    );
  return (
    <section aria-labelledby="semanas" className="flex flex-col gap-2">
      <SectionTitle id="semanas">Próximas semanas</SectionTitle>
      <Semanas {...props} />
    </section>
  );
}

function Semanas(props: { semanas: Semana[]; now: string; timeZone: string }) {
  return (
    <>
      <ListaDeSemanas {...props} />
      <div className="flex flex-wrap gap-x-6">
        <Link href="/app/semanas" className={acaoDeLinha}>
          Ver 8 semanas <span aria-hidden>›</span>
        </Link>
        <Link href="/app/passagens" className={acaoDeLinha}>
          Ver todas as viagens <span aria-hidden>›</span>
        </Link>
      </div>
    </>
  );
}

/**
 * Uma semana por item: o período, os feriados e, lado a lado, a ida e a volta. A comprada é
 * uma janela com o céu da saída; a que falta é um lugar vazio, tracejado, com o menor preço.
 */
export function ListaDeSemanas({
  semanas,
  now,
  timeZone,
  marcar = false,
  aberta = false,
}: {
  semanas: Semana[];
  now: string;
  timeZone: string;
  /** Mostra "Não viajo" e "Desfazer" (só na tela das 8 semanas). */
  marcar?: boolean;
  /** As escolhas de "Não viajo" já à vista (vindo do aviso). */
  aberta?: boolean;
}) {
  return (
    <ol className={lista}>
      {semanas.map((s) => (
        <li key={s.inicio} className="flex flex-col gap-2 py-3.5">
          <h3 className="text-apagado text-sm">
            <span className="text-texto-medio font-medium">
              {ddmm(s.inicio)} a {ddmm(s.fim)}
            </span>
            {s.feriados.length ? ` · ${s.feriados.join(", ")}` : null}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {(["Ida", "Volta"] as const).map((nome) => {
              const perna = nome === "Ida" ? s.ida : s.volta;
              return perna?.tipo === "sem-viagem" ? (
                <Vazia key={nome} nome={nome} texto="Não viajo">
                  {marcar ? (
                    <Desfazer
                      marcas={perna.marcas}
                      rotulo={`a ${nome.toLowerCase()} da semana de ${ddmm(s.inicio)}`}
                    />
                  ) : null}
                </Vazia>
              ) : (
                <LadoDaSemana key={nome} nome={nome} perna={perna} now={now} timeZone={timeZone} />
              );
            })}
            {s.outras.map((f) => (
              <Viagem key={f.id} nome="Outra" f={f} nota={`${f.origin} → ${f.destination}`} />
            ))}
          </div>
          {marcar ? <NaoViajo semana={s} aberta={aberta} /> : null}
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

function LadoDaSemana({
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
  if (perna.tipo === "comprada")
    return (
      <Viagem
        nome={nome}
        f={perna.voo}
        nota={isBus(perna.voo.airline) ? "Ônibus" : null}
        situacao={perna.passou ? "Feita" : "Comprada"}
      />
    );
  if (perna.tipo === "sem-uso")
    return <Viagem nome={nome} f={perna.voo} nota="Não vou usar" parada />;
  if (perna.tipo === "falta") return <Falta {...{ nome, perna, now, timeZone }} />;
  return <Vazia nome={nome} texto={SEM_COMPRA[perna.tipo]} />;
}

const LUGAR = "flex min-h-24 min-w-0 rounded-xl p-2.5 text-sm";

/**
 * O trecho que falta comprar: abre a compra do voo mais barato ou, se a fonte não disse o
 * número dele, o monitor, que mostra os preços de cada dia.
 */
function Falta({
  nome,
  perna,
  now,
  timeZone,
}: {
  nome: string;
  perna: Extract<Perna, { tipo: "falta" }>;
  now: string;
  timeZone: string;
}) {
  const { preco } = perna;
  return (
    <Link
      href={preco?.comprar ?? `/app/monitor/${perna.monitorId}`}
      className={`${LUGAR} border-linha-forte hover:border-ceu hover:bg-fundo-sutil flex-col border-[1.5px] border-dashed`}
    >
      <span className="text-apagado">{nome}</span>{" "}
      <span className="text-texto-forte font-semibold">Falta, {datasOu(perna.datas)}</span>{" "}
      {preco ? (
        <>
          <span className="text-apagado">
            {[diaEHora(preco.date, preco.time), quandoFoiVisto(preco.vistoEm, now, timeZone)]
              .filter(Boolean)
              .join(", ")}
          </span>{" "}
          <span className="font-placa text-texto-forte mt-auto text-2xl leading-tight font-bold">
            <span className="sr-only">Menor preço: </span>
            {reaisCurtos(preco.cents)}
          </span>
          {preco.comprar ? (
            <span className="font-placa text-ceu text-base font-medium">
              Comprar <span aria-hidden>›</span>
            </span>
          ) : null}
        </>
      ) : (
        <span className="text-apagado">Sem preço ainda</span>
      )}
    </Link>
  );
}

/** Uma viagem já comprada: a janela, o dia e a hora, com o caminho para a passagem. */
function Viagem({
  nome,
  f,
  nota,
  situacao,
  parada = false,
}: {
  nome: string;
  f: FlightRow;
  nota: string | null;
  situacao?: "Feita" | "Comprada";
  /** Comprada, mas ela não vai usar: a janela apagada. */
  parada?: boolean;
}) {
  const { semana, data, hora } = partesDaPartida(f);
  return (
    <Link
      href={`/app/passagens/${f.booking_id}`}
      className={`${LUGAR} bg-ceu-fundo hover:ring-ceu items-center gap-2.5 hover:ring-2`}
    >
      <span className={parada ? "opacity-50 grayscale" : undefined}>
        <Janela origem={f.origin} hora={hora} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-apagado">{nome}</span>{" "}
        <span className="text-texto-forte font-semibold">
          {semana} {data}
          <span className="sr-only"> às</span>
        </span>{" "}
        <span className="font-placa text-texto-forte text-2xl leading-tight font-bold tabular-nums">
          {hora}
        </span>{" "}
        {nota ? <span className="text-apagado">{nota}</span> : null}{" "}
        {situacao ? (
          <span className="text-sucesso flex items-center gap-1 font-medium">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            {situacao}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Nada a comprar neste sentido: já passou, feriado, outro meio ou "Não viajo". */
function Vazia({ nome, texto, children }: { nome: string; texto: string; children?: ReactNode }) {
  return (
    <div className={`${LUGAR} text-apagado flex-col`}>
      <span>{nome}</span> <span>{texto}</span>
      {children}
    </div>
  );
}
