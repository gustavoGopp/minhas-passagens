import Link from "next/link";
import { Janela } from "@/components/ceu";
import { Icone, ICONE } from "@/components/icones";
import { lista, SectionTitle } from "@/components/ui";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import type { Conselheiro } from "@/lib/semanas/conselho";
import { companhiaDo } from "@/lib/semanas/compras";
import { datasOu, quandoFoiVisto, semConfirmar } from "@/lib/semanas/textos";
import { enderecoDoTrecho, tetoEmPalavras, type Teto } from "@/lib/semanas/trecho";
import { isBus } from "@/lib/trips/airlines";
import { partesDoVoo } from "@/lib/viagens/partes-do-voo";
import { porMes, type Lado, type LinhaDaSemana } from "@/lib/viagens/semanas-na-tela";
import { Desfazer, NaoViajo } from "../../semanas/nao-viajo";

interface Tela {
  /** O teto de cada busca de preço, para dizer "Dentro do teto". */
  tetos: Map<string, Teto>;
  /** Comprar, esperar ou ir de ônibus, em cada trecho que falta. */
  conselhoDe: Conselheiro;
  now: string;
  timeZone: string;
  /** As escolhas de "Não viajo" já à vista (vindo do aviso). */
  aberta?: boolean;
}

/** As semanas da rotina, uma linha para cada, juntas pelo mês. */
export function ListaDeSemanas({ linhas, ...tela }: Tela & { linhas: LinhaDaSemana[] }) {
  return porMes(linhas).map(({ mes, linhas: doMes }) => (
    <section key={mes} aria-labelledby={`mes-${mes}`} className="flex flex-col gap-2">
      <SectionTitle id={`mes-${mes}`}>{mes}</SectionTitle>
      <ul className={lista}>
        {doMes.map((l) => (
          <li key={l.inicio} data-semana={l.tipo}>
            {l.tipo === "folga" ? (
              <Folga l={l} />
            ) : l.tipo === "pronta" ? (
              <Pronta l={l} />
            ) : (
              <Falta l={l} {...tela} />
            )}
          </li>
        ))}
      </ul>
    </section>
  ));
}

const desfazer = (l: LinhaDaSemana) =>
  l.marcas.length ? <Desfazer marcas={l.marcas} rotulo={`a semana de ${l.dias}`} /> : null;

function Folga({ l }: { l: LinhaDaSemana }) {
  return (
    <div className="text-apagado flex min-h-12 items-center gap-3.5 py-2 text-sm">
      <span className="flex w-20 shrink-0 justify-center">
        <Icone d={ICONE.feriado} />
      </span>
      <p className="flex-1">
        <span className="text-texto-medio font-medium">{l.dias}</span> · {l.texto}
      </p>
      {desfazer(l)}
    </div>
  );
}

/** As duas janelas: a comprada mostra o céu da saída; a que falta é o lugar vazio, tracejado. */
function Janelas({ lados }: { lados: Lado[] }) {
  return (
    <span aria-hidden className="flex w-20 shrink-0 gap-1.5">
      {lados.map(({ qual, perna }) => {
        if (perna.tipo === "falta")
          return (
            <span
              key={qual}
              className="border-linha-forte h-12 w-9 rounded-[14px] border-2 border-dashed"
            />
          );
        if (perna.tipo !== "comprada" && perna.tipo !== "sem-uso")
          return (
            <span
              key={qual}
              className="bg-fundo-sutil flex h-12 w-9 items-center justify-center rounded-[14px]"
            />
          );
        if (isBus(perna.voo.airline))
          return (
            <span
              key={qual}
              className="bg-fundo-sutil flex h-12 w-9 items-center justify-center rounded-[14px]"
            >
              <Icone d={ICONE.onibus} />
            </span>
          );
        return (
          <Janela
            key={qual}
            origem={perna.voo.origin}
            hora={partesDoVoo(perna.voo).hora}
            className={`h-12 w-9 ${perna.tipo === "sem-uso" ? "opacity-50 grayscale" : ""}`}
          />
        );
      })}
    </span>
  );
}

/** O texto da semana; o trecho comprado leva à passagem dele. */
function Titulo({ l }: { l: LinhaDaSemana }) {
  const compradas = l.lados.flatMap(({ qual, perna }) =>
    perna.tipo === "comprada" || perna.tipo === "sem-uso" ? [{ qual, f: perna.voo }] : [],
  );
  const passagens = [...new Map(compradas.map((c) => [c.f.booking_id, c])).values()];
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <h3 className="font-placa text-texto-forte text-lg leading-tight font-semibold">{l.dias}</h3>
      <p className="text-apagado text-sm">{l.texto}</p>
      {passagens.length ? (
        <p className="flex gap-x-5">
          {passagens.map(({ qual, f }) => (
            <Link
              key={f.id}
              href={`/app/passagens/${f.booking_id}`}
              className="font-placa text-ceu hover:text-texto-forte inline-flex min-h-11 min-w-11 items-center text-base font-medium"
            >
              {passagens.length === 1 && compradas.length > 1
                ? "Ver passagem"
                : qual === "ida"
                  ? "Ver ida"
                  : "Ver volta"}
              <span className="sr-only">, {l.dias}</span>
            </Link>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function Pronta({ l }: { l: LinhaDaSemana }) {
  const certa = l.lados.every((x) => x.perna.tipo === "comprada");
  return (
    <div className="flex items-start gap-3.5 pt-3 pb-1">
      <Janelas lados={l.lados} />
      <Titulo l={l} />
      {certa ? <Icone d={ICONE.certo} className="text-sucesso mt-1" /> : desfazer(l)}
    </div>
  );
}

function Falta({ l, aberta, ...tela }: Tela & { l: LinhaDaSemana }) {
  return (
    <div className="flex flex-col gap-2 pt-3.5 pb-1">
      <div className="flex items-start gap-3.5">
        <Janelas lados={l.lados} />
        <Titulo l={l} />
      </div>
      <div className="border-linha-forte divide-linha flex flex-col divide-y rounded-xl border-[1.5px] border-dashed px-3">
        {l.lados.map(({ qual, perna }) =>
          perna.tipo === "falta" ? <Preco key={qual} qual={qual} perna={perna} {...tela} /> : null,
        )}
      </div>
      <div className="flex flex-wrap gap-x-6">
        <NaoViajo semana={l.semana} aberta={aberta} />
        {desfazer(l)}
      </div>
    </div>
  );
}

/** O trecho que falta: o preço mais baixo de agora, e o toque abre a tela dele. */
function Preco({
  qual,
  perna,
  tetos,
  conselhoDe,
  now,
  timeZone,
}: Tela & { qual: "ida" | "volta"; perna: Extract<Lado["perna"], { tipo: "falta" }> }) {
  const { preco, datas, trecho } = perna;
  const teto = preco && tetos.get(preco.monitorId);
  const tom = teto && tetoEmPalavras(preco.cents, teto);
  const conselho = conselhoDe(qual, perna);
  const nota = [tom?.texto, conselho?.titulo].filter(Boolean).join(". ");
  return (
    <Link
      href={enderecoDoTrecho(qual, trecho.dia)}
      className="hover:bg-fundo-sutil -mx-2 flex min-h-14 items-center justify-between gap-3 rounded-lg px-2 py-2.5"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-texto-forte font-semibold">{qual === "ida" ? "Ida" : "Volta"}</span>{" "}
        <span className="text-apagado text-sm">
          {preco
            ? [
                diaEHora(preco.date, preco.time),
                companhiaDo(preco),
                quandoFoiVisto(preco.vistoEm, now, timeZone),
                semConfirmar(preco),
              ]
                .filter(Boolean)
                .join(", ")
            : `${datasOu(datas)}, sem preço ainda`}
        </span>{" "}
        {nota ? (
          <span
            className={`text-sm font-semibold ${conselho?.tipo === "comprar" ? "text-sucesso" : "text-texto-medio"}`}
          >
            {nota}
          </span>
        ) : null}
      </span>{" "}
      <span className="flex shrink-0 items-center gap-2">
        {preco ? (
          <span className="font-placa text-texto-forte text-3xl font-bold tabular-nums">
            {reaisCurtos(preco.cents)}
          </span>
        ) : null}
        <span aria-hidden className="font-placa text-ceu text-xl">
          ›
        </span>
      </span>
    </Link>
  );
}
