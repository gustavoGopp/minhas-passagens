import Link from "next/link";
import type { ReactNode } from "react";
import { Janela } from "@/components/ceu";
import { MiniHistorico } from "@/components/mini-historico";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import { Abridor, acaoDeLinha, bloco, lista, SectionTitle } from "@/components/ui";
import { reaisCurtos } from "@/lib/prices/lista";
import {
  comparado,
  contar,
  diaCurto,
  enderecoDoPainel,
  faixaDe,
  filtrar,
  pertoDoAlvo,
  porData,
  porRota,
  type Faixa,
  type Filtro,
  type PrecoDeUmDia,
} from "@/lib/prices/painel";
import type { MonitorNaTela } from "./dados";
import { ESTADO, Icone } from "./icone";

/** Quantos monitores de cada rota ficam à vista; o resto abre com um toque. */
const A_VISTA = 4;

/**
 * Preços com muitos monitores (docs/DESIGN.md): o placar que também filtra, a busca, o que
 * está no alvo em destaque e o resto em linhas curtas, por rota ou por data.
 */
export function Painel({ monitores, filtro }: { monitores: MonitorNaTela[]; filtro: Filtro }) {
  const daBusca = filtrar(monitores, { ver: null, q: filtro.q });
  const dias = daBusca.flatMap((m) => m.dias);
  const porDia = filtro.por === "data";
  // Contados depois da busca e da troca de lista: o número é sempre o do que o toque mostra.
  const contagem = contar(porDia ? porData(dias).flatMap((m) => m.dias) : daBusca);
  return (
    <>
      <div className="flex flex-col gap-3">
        <Placar contagem={contagem} filtro={filtro} falhas={porDia ? 0 : falhasDe(daBusca)} />
        <Busca filtro={filtro} />
        <Troca filtro={filtro} />
      </div>
      {porDia ? (
        <PorData dias={dias} filtro={filtro} falhas={falhasDe(daBusca)} />
      ) : (
        <PorRota itens={daBusca} filtro={filtro} />
      )}
    </>
  );
}

const falhasDe = (itens: MonitorNaTela[]) =>
  itens.filter((m) => m.tipo === "falhou" || m.tipo === "sem-chave").length;

const NOME: Record<Faixa, string> = {
  alvo: "no alvo",
  perto: "perto",
  acima: "acima",
  "sem-preco": "sem preço",
  parado: "parados",
};

function Placar({
  contagem,
  filtro,
  falhas,
}: {
  contagem: Record<Faixa, number>;
  filtro: Filtro;
  falhas: number;
}) {
  const href = (ver: Faixa) =>
    enderecoDoPainel({ ...filtro, ver: filtro.ver === ver ? null : ver });
  const menores = (["sem-preco", "parado"] as const).filter(
    (f) => contagem[f] > 0 || filtro.ver === f,
  );
  return (
    <nav aria-label="Filtrar por situação" className="flex flex-col gap-2">
      <ul className="grid grid-cols-3 gap-2 sm:gap-3">
        {(["alvo", "perto", "acima"] as const).map((f) => (
          <li key={f}>
            <Link
              href={href(f)}
              scroll={false}
              aria-current={filtro.ver === f ? "true" : undefined}
              className={`flex flex-col rounded-2xl px-4 py-3 ${
                filtro.ver === f
                  ? "bg-ceu-fundo ring-ceu ring-2 forced-colors:outline-2"
                  : "bg-superficie hover:ring-linha-forte hover:ring-1"
              }`}
            >
              <span
                className={`font-placa text-4xl leading-none font-bold tabular-nums ${
                  f === "alvo" && contagem.alvo ? "text-sucesso" : "text-texto-forte"
                }`}
              >
                {contagem[f]}
              </span>{" "}
              <span className="text-texto-medio text-sm">
                {/* Por data, cada número é de dias, não de monitores. */}
                {filtro.por === "data"
                  ? `${contagem[f] === 1 ? "dia" : "dias"} ${NOME[f]}`
                  : NOME[f]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {menores.length ? (
        <ul className="flex flex-wrap gap-2">
          {menores.map((f) => (
            <li key={f}>
              <Link
                href={href(f)}
                scroll={false}
                aria-current={filtro.ver === f ? "true" : undefined}
                className={`font-placa inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 font-medium ${
                  filtro.ver === f
                    ? "bg-ceu-fundo text-ceu ring-ceu ring-2 forced-colors:outline-2"
                    : "bg-superficie text-texto-medio hover:ring-linha-forte hover:ring-1"
                }`}
              >
                {f === "parado" && falhas ? (
                  <Icone desenho="problema" className="text-erro" />
                ) : null}
                {contagem[f]} {f === "parado" && contagem[f] === 1 ? "parado" : NOME[f]}
                {f === "parado" && falhas ? `, ${falhas} com problema` : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  );
}

/** Um formulário comum, que funciona sem JavaScript; o filtro ligado continua. */
function Busca({ filtro }: { filtro: Filtro }) {
  return (
    <form method="get" action="/app/monitor" role="search" className="relative">
      <label htmlFor="busca-de-monitor" className="sr-only">
        Buscar monitor por nome, cidade ou aeroporto
      </label>
      {filtro.ver ? <input type="hidden" name="ver" value={filtro.ver} /> : null}
      {filtro.por === "data" ? <input type="hidden" name="por" value="data" /> : null}
      <input
        id="busca-de-monitor"
        name="q"
        type="search"
        defaultValue={filtro.q}
        maxLength={60}
        placeholder="Buscar cidade ou monitor"
        className="bg-superficie text-texto-forte placeholder:text-apagado border-linha-forte min-h-12 w-full rounded-xl border pr-13 pl-4 text-base"
      />
      <button
        type="submit"
        aria-label="Buscar"
        className="text-ceu hover:text-texto-forte absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-xl"
      >
        <Icone desenho="lupa" className="" />
      </button>
    </form>
  );
}

/** "Por rota" ou "Por data". */
function Troca({ filtro }: { filtro: Filtro }) {
  // "Sem preço" e "parados" não têm data para mostrar: a troca volta a ver tudo.
  const ver =
    filtro.ver === "sem-preco" || filtro.ver === "parado" ? { ...filtro, ver: null } : filtro;
  return (
    <nav aria-label="Arrumar a lista" className="bg-ceu-fundo grid grid-cols-2 rounded-xl p-1">
      {(["rota", "data"] as const).map((por) => (
        <Link
          key={por}
          href={enderecoDoPainel({ ...ver, por })}
          scroll={false}
          aria-current={filtro.por === por ? "true" : undefined}
          className={`font-placa flex min-h-11 items-center justify-center rounded-lg font-semibold ${
            filtro.por === por
              ? "bg-superficie text-texto-forte forced-colors:outline-2"
              : "text-ceu"
          }`}
        >
          Por {por}
        </Link>
      ))}
    </nav>
  );
}

function Nada({ filtro }: { filtro: Filtro }) {
  const situacao = filtro.ver ? ` em “${NOME[filtro.ver]}”` : "";
  const filtrada = Boolean(filtro.ver || filtro.q);
  return (
    <div className={`${bloco} flex flex-col items-start gap-1`}>
      <p className="text-texto-forte">
        {!filtrada
          ? "Nenhum dia com preço por enquanto."
          : filtro.q
            ? `Nada encontrado para “${filtro.q}”${situacao}.`
            : `Nada${situacao} agora.`}
      </p>
      <Link
        // Com os dois ligados, o primeiro toque tira só a situação: a busca continua.
        href={enderecoDoPainel(
          filtrada
            ? { ver: null, por: filtro.por, q: filtro.ver ? filtro.q : "" }
            : { ver: null, por: "rota", q: "" },
        )}
        className="font-placa text-ceu inline-flex min-h-11 items-center font-medium"
      >
        {!filtrada
          ? "Ver por rota"
          : filtro.ver && filtro.q
            ? "Buscar em todas as situações"
            : "Ver todos"}
      </Link>
    </div>
  );
}

function PorRota({ itens, filtro }: { itens: MonitorNaTela[]; filtro: Filtro }) {
  const filtrada = Boolean(filtro.ver || filtro.q);
  // Sem filtro, os parados ficam no fim, atrás de um toque: não pedem compra nenhuma.
  const vistos = filtrar(itens, { ver: filtro.ver, q: "" }).filter(
    (m) => filtrada || faixaDe(m.tipo) !== "parado",
  );
  const parados = filtrada ? 0 : itens.length - vistos.length;
  if (!vistos.length && !parados) return <Nada filtro={filtro} />;
  // Sem filtro, o que está no alvo sobe para o destaque e não se repete na rota; a conta e o
  // menor preço do título continuam sendo os da rota inteira.
  const noAlvo = filtro.ver ? [] : vistos.filter((m) => m.tipo === "alvo").sort(pertoDoAlvo);
  const rotas = porRota(vistos)
    .map((r) => ({
      ...r,
      total: r.itens.length,
      itens: r.itens.filter((m) => !noAlvo.includes(m)),
      variosAeroportos: new Set(r.itens.map((m) => `${m.origem}${m.destino}`)).size > 1,
    }))
    .filter((r) => r.itens.length);
  return (
    <>
      {noAlvo.length ? (
        <section aria-labelledby="no-alvo" className="flex flex-col gap-2">
          <SectionTitle id="no-alvo">No alvo agora</SectionTitle>
          <ul className="grid gap-3 sm:grid-cols-2">
            {noAlvo.map((m) => (
              <NoAlvo key={m.id} m={m} />
            ))}
          </ul>
        </section>
      ) : null}
      {rotas.map((r, i) => (
        <section key={r.titulo} aria-labelledby={`rota-${i}`} className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <SectionTitle id={`rota-${i}`}>
              {r.titulo} <span className="text-apagado font-medium">{r.total}</span>
            </SectionTitle>
            {r.menorCents != null ? (
              <span className="text-apagado text-sm">a partir de {reaisCurtos(r.menorCents)}</span>
            ) : null}
          </div>
          <Recolhida
            aberta={filtrada || r.itens.length <= A_VISTA + 1}
            itens={r.itens.map((m) => (
              <LinhaCurta key={m.id} m={m} comAeroportos={r.variosAeroportos} />
            ))}
          />
        </section>
      ))}
      {parados ? (
        <Link
          href={enderecoDoPainel({ ...filtro, ver: "parado" })}
          className={`${acaoDeLinha} self-start`}
        >
          {parados === 1 ? "Ver o monitor parado" : `Ver os ${parados} monitores parados`}{" "}
          <span aria-hidden>›</span>
        </Link>
      ) : null}
    </>
  );
}

/** "sex 05/02, 07:30, Gol"; quando o título já é o dia, ele não se repete. */
const vooDe = (m: MonitorNaTela) =>
  [m.voo?.dia === m.titulo ? null : m.voo?.dia, m.voo?.hora, m.voo?.companhia]
    .filter(Boolean)
    .join(", ");

/** Uma lista com os primeiros à vista e o resto em "Ver os outros 8". */
function Recolhida({ itens, aberta }: { itens: ReactNode[]; aberta: boolean }) {
  if (aberta) return <ul className={lista}>{itens}</ul>;
  return (
    <div className="bg-superficie rounded-2xl px-4 sm:px-5">
      <ul className="divide-linha flex flex-col divide-y">{itens.slice(0, A_VISTA)}</ul>
      <details className="group border-linha border-t">
        <Abridor>Ver os outros {itens.length - A_VISTA}</Abridor>
        <ul className="divide-linha border-linha flex flex-col divide-y border-t">
          {itens.slice(A_VISTA)}
        </ul>
      </details>
    </div>
  );
}

/** Um preço no alvo: a janela do voo, o preço grande e quanto está abaixo. */
function NoAlvo({ m }: { m: MonitorNaTela }) {
  return (
    <li>
      <Link
        href={`/app/monitor/${m.id}`}
        className="bg-superficie hover:ring-linha-forte flex h-full items-center gap-3.5 rounded-2xl p-4 hover:ring-1"
      >
        {m.voo ? <Janela origem={m.origem} hora={m.voo.hora} /> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
            {m.titulo}
          </span>{" "}
          {m.voo ? (
            <span className="text-texto-medio text-sm">
              {m.origem} → {m.destino} · {vooDe(m)}
            </span>
          ) : null}{" "}
          <span className="text-sucesso flex items-center gap-1 text-sm font-semibold">
            <Icone desenho="ok" className="text-sucesso" />
            {m.precoCents != null ? comparado(m.precoCents, m.alvoCents) : "No alvo"}
          </span>{" "}
          {m.opiniao ? <OpiniaoDoPreco opiniao={m.opiniao} /> : null}
        </span>{" "}
        <span className="font-placa text-texto-forte shrink-0 text-3xl font-bold tabular-nums">
          {m.linha.preco}
        </span>
      </Link>
    </li>
  );
}

/** Um monitor numa linha: o nome e o voo, o histórico em miniatura e o preço. */
function LinhaCurta({ m, comAeroportos }: { m: MonitorNaTela; comAeroportos: boolean }) {
  const e = ESTADO[m.tipo];
  const parado = faixaDe(m.tipo) === "parado";
  return (
    <li>
      <Link
        href={`/app/monitor/${m.id}`}
        className="hover:bg-fundo-sutil -mx-2 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-texto-forte leading-snug font-medium">{m.titulo}</span>{" "}
          {comAeroportos ? (
            <span className="text-apagado text-sm">
              {m.origem} → {m.destino}
            </span>
          ) : null}{" "}
          {m.voo ? (
            <span className="text-apagado text-sm">{vooDe(m)}</span>
          ) : (
            <>
              <span className="flex items-center gap-1.5 text-sm">
                <Icone desenho={e.desenho} className={e.icone} />
                <span className={e.palavra}>{m.linha.estado.palavra}</span>
              </span>{" "}
              {parado && m.tipo !== "pausado" ? (
                <span className="text-apagado text-sm">{m.linha.apoio}</span>
              ) : null}
            </>
          )}
        </span>{" "}
        {m.precoCents != null ? (
          <>
            <span className="w-14 shrink-0 max-[359px]:hidden sm:w-28">
              <MiniHistorico cents={m.historico} alvo={m.alvoCents} baixo />
            </span>
            <span className="flex w-26 shrink-0 flex-col items-end">
              <span className="font-placa text-texto-forte text-xl leading-tight font-bold tabular-nums">
                {m.linha.preco}
              </span>{" "}
              <Distancia tipo={m.tipo} preco={m.precoCents} alvo={m.alvoCents} />
            </span>
          </>
        ) : null}{" "}
        {m.opiniao ? (
          <span className="flex w-full">
            <OpiniaoDoPreco opiniao={m.opiniao} />
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/** "R$ 14 acima" ou "perto, +R$ 14": curto na tela, inteiro para o leitor de tela. */
function Distancia({
  tipo,
  preco,
  alvo,
}: {
  tipo: MonitorNaTela["tipo"];
  preco: number;
  alvo: number;
}) {
  const inteiro = comparado(preco, alvo);
  const [curto] = inteiro.split(" do alvo");
  const perto = tipo === "perto";
  return (
    <span
      className={`text-right text-sm whitespace-nowrap ${
        tipo === "alvo"
          ? "text-sucesso font-semibold"
          : perto
            ? "text-texto-forte font-semibold"
            : "text-apagado"
      }`}
    >
      <span aria-hidden>{perto ? `perto, +${curto.replace(" acima", "")}` : curto}</span>
      <span className="sr-only">{perto ? `perto, ${inteiro}` : inteiro}</span>
    </span>
  );
}

/** Por data só aparece quem tem preço: quem parou com problema fica dito embaixo. */
function ComProblema({ falhas, q }: { falhas: number; q: string }) {
  if (!falhas) return null;
  return (
    <Link
      href={enderecoDoPainel({ ver: "parado", por: "rota", q })}
      className={`${acaoDeLinha} gap-1.5 self-start`}
    >
      <Icone desenho="problema" className="text-erro" />
      {falhas === 1 ? "1 monitor com problema" : `${falhas} monitores com problema`}{" "}
      <span aria-hidden>›</span>
    </Link>
  );
}

function PorData({
  dias,
  filtro,
  falhas,
}: {
  dias: PrecoDeUmDia[];
  filtro: Filtro;
  falhas: number;
}) {
  const meses = porData(dias)
    .map((m) => ({ ...m, dias: filtrar(m.dias, { ver: filtro.ver, q: "" }) }))
    .filter((m) => m.dias.length);
  return (
    <>
      {meses.length ? null : <Nada filtro={filtro} />}
      {meses.map((m, i) => (
        <section key={m.titulo} aria-labelledby={`mes-${i}`} className="flex flex-col gap-2">
          <SectionTitle id={`mes-${i}`}>{m.titulo}</SectionTitle>
          <ul className={lista}>
            {m.dias.map((d) => (
              <Dia key={`${d.data}-${d.origem}-${d.destino}`} d={d} />
            ))}
          </ul>
        </section>
      ))}
      <ComProblema falhas={falhas} q={filtro.q} />
    </>
  );
}

/** O mais barato de um dia, na rota: a janela do voo, o dia e o preço. */
function Dia({ d }: { d: PrecoDeUmDia }) {
  const e = ESTADO[d.tipo];
  return (
    <li>
      <Link
        href={`/app/monitor/${d.monitorId}`}
        className="hover:bg-fundo-sutil -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-2"
      >
        <Janela origem={d.origem} hora={d.hora} className="h-10 w-8 rounded-[11px]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-texto-forte leading-snug font-medium">
            {diaCurto(d.data)}, {d.hora}
          </span>{" "}
          <span className="text-apagado text-sm">
            {d.origem} → {d.destino}, {d.companhia}
          </span>
        </span>{" "}
        <span className="flex shrink-0 flex-col items-end">
          <span className="font-placa text-texto-forte text-xl leading-tight font-bold tabular-nums">
            {reaisCurtos(d.precoCents)}
          </span>{" "}
          {d.tipo === "acima" ? null : (
            <span className={`flex items-center gap-1 text-sm ${e.palavra}`}>
              <Icone desenho={e.desenho} className={`h-4 w-4 ${e.icone}`} />
              {d.tipo === "alvo" ? "no alvo" : "perto"}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
