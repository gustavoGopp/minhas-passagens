import Link from "next/link";
import { Ceu } from "@/components/ceu";
import { ConselhoDoTrecho } from "@/components/conselho-do-trecho";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import { PriceChart } from "@/components/price-chart";
import { Abridor, acaoDeLinha, bloco, button, Estado, lista, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ceuDe } from "@/lib/dia-do-voo/ceu";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { addDays, weekday } from "@/lib/holidays/dates";
import { loadHolidayContext } from "@/lib/holidays/context";
import { nearThreshold } from "@/lib/prices/alerts";
import { googleFlightsSearchUrl } from "@/lib/prices/buy-link";
import { carregarComparador } from "@/lib/prices/historico";
import type { Opiniao } from "@/lib/prices/opiniao";
import { reaisCurtos } from "@/lib/prices/lista";
import { listMonitors } from "@/lib/prices/repo";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import { conselheiro, type Conselho } from "@/lib/semanas/conselho";
import { companhiaDo } from "@/lib/semanas/compras";
import { precosDosDias, precosVistos } from "@/lib/semanas/precos";
import { semanasDaPessoa } from "@/lib/semanas/repo";
import { rotinaDe, type PrecoVisto } from "@/lib/semanas/semanas";
import { ddmm, datasOu, googleQuando } from "@/lib/semanas/textos";
import { historicoDoTrecho, menorDeCadaDia, tetoEmPalavras, type Teto } from "@/lib/semanas/trecho";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { utcToLocal } from "@/lib/trips/time";
import { CheckNowButton } from "../../monitor/_detalhe/check-now-button";
import { erroDaChecagem } from "../../monitor/erro-da-checagem";
import { Marcar } from "../../semanas/nao-viajo";

const porExtenso = (dia: string, hora: string | null = null) =>
  `${WEEKDAYS_PT[weekday(dia)]} ${ddmm(dia)}${hora ? ` às ${hora}` : ""}`;

/** O trecho que falta numa semana: o melhor preço de agora, o que mais serve e como andou. */
export async function TrechoDaRotina({ qual, dia }: { qual: "ida" | "volta"; dia: string }) {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const supabase = await createSupabaseServerClient();
  const [{ bookings, flights }, ctx, monitores] = await Promise.all([
    listTrips(user.id),
    loadHolidayContext(user.id),
    listMonitors(user.id),
  ]);
  const homeCity = ctx.profile?.home_city ?? null;
  const timeZone = ctx.profile?.timezone || DEFAULT_TZ;
  const rotina = rotinaDe(monitores, homeCity);
  const sentido = rotina?.[qual];
  const semanas = await semanasDaPessoa(supabase, {
    userId: user.id,
    monitores,
    bookings,
    flights,
    holidays: ctx.holidays,
    homeCity,
    timeZone,
    now,
    quantas: 52,
  });
  const perna = semanas
    ?.map((s) => s[qual])
    .find((p) => p?.tipo === "falta" && p.trecho.dia === dia);
  if (!sentido || perna?.tipo !== "falta") return <Resolvido qual={qual} dia={dia} />;

  const ids = sentido.monitores.map((m) => m.id);
  const [vistos, historico, comparador] = await Promise.all([
    precosVistos(supabase, user.id, rotina, now, addDays(perna.datas.at(-1) ?? dia, 1)),
    precosDosDias(supabase, user.id, { sentido, datas: perna.datas, now }),
    carregarComparador(supabase, user.id, { monitores, ctx }),
  ]);
  const melhor = perna.preco;
  const outros = menorDeCadaDia(
    vistos.filter((p) => ids.includes(p.monitorId) && perna.datas.includes(p.date)),
  ).filter((p) => p.date !== melhor?.date);
  const monitor = monitores.find((m) => m.id === perna.monitorId);
  const opiniao =
    melhor && monitor && comparador
      ? comparador.opiniao({
          trecho: sentido,
          data: melhor.date,
          cents: melhor.cents,
          tetoCents: nearThreshold(monitor),
          confirmado: true,
          podeComprar:
            melhor.time !== null && utcToLocal(melhor.vistoEm, timeZone).slice(0, 10) === ctx.today,
        })
      : null;
  const conselho = conselheiro({
    rotina,
    monitores,
    holidays: ctx.holidays,
    hoje: ctx.today,
    timeZone,
    comparador,
  })(qual, perna);
  const erro = erroDaChecagem(monitor?.last_error);
  const visto = (p: PrecoVisto) => googleQuando(p.vistoEm, now, timeZone);
  const origem = sentido.origin;
  const nova = `/app/nova?${new URLSearchParams({
    de: origem,
    para: sentido.destination,
    data: melhor?.date ?? perna.datas[0],
  })}`;

  return (
    <>
      <h1 className="font-placa text-3xl font-bold">Falta a {qual}</h1>
      <section
        aria-label="O melhor preço de agora"
        className="bg-superficie overflow-hidden rounded-3xl"
      >
        <Ceu
          ceu={ceuDe(origem, melhor?.time ?? sentido.slots[0].from)}
          className={`h-32 sm:h-44 ${melhor ? "" : "opacity-60"}`}
        />
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <p className="text-texto-forte text-lg font-semibold">
            {melhor
              ? [porExtenso(melhor.date, melhor.time), companhiaDo(melhor), visto(melhor)]
                  .filter(Boolean)
                  .join(", ")
              : datasOu(perna.datas)}
          </p>
          <div className="flex items-end justify-between gap-3">
            <span
              className={`font-placa leading-none font-bold tracking-tight ${melhor ? "text-7xl tabular-nums" : "text-4xl"}`}
            >
              {melhor ? reaisCurtos(melhor.cents) : "Sem preço ainda"}
            </span>
            <span className="font-placa text-right text-lg leading-tight font-semibold">
              {cidadeCurta(origem)}
              <br />→ {cidadeCurta(sentido.destination)}
            </span>
          </div>
          <OQueFazer
            preco={melhor}
            teto={monitor}
            conselho={conselho}
            opiniao={opiniao}
            busca={googleFlightsSearchUrl({
              origin: origem,
              destination: sentido.destination,
              date: melhor?.date ?? perna.datas[0],
            })}
          />
          <div className="flex flex-wrap gap-x-6">
            <Link href={nova} className={acaoDeLinha}>
              Já comprei
            </Link>
            <Marcar pernas={[perna]} className={acaoDeLinha}>
              Não viajo
            </Marcar>
          </div>
        </div>
      </section>
      {erro ? <Estado tom="problema">{erro}</Estado> : null}
      {outros.length ? (
        <section aria-labelledby="tambem" className="flex flex-col gap-2">
          <SectionTitle id="tambem">Também serve</SectionTitle>
          <ul className={lista}>
            {outros.map((p) => (
              <OutroDia key={p.date} preco={p} visto={visto(p)} />
            ))}
          </ul>
        </section>
      ) : null}
      <ComoAndou historico={historico} teto={monitor?.target_cents ?? 0} timeZone={timeZone} />
      <details className="group">
        <Abridor>Ver o preço agora</Abridor>
        <div className={`${bloco} flex flex-col items-start gap-2`}>
          <p className="text-texto-medio text-sm">
            O app pergunta ao Google toda manhã. Aqui ele pergunta de novo, na hora.
          </p>
          <CheckNowButton id={perna.monitorId} datas={perna.datas.filter((d) => d > ctx.today)} />
          <Link href={`/app/trecho/${perna.monitorId}`} className={acaoDeLinha}>
            Ver tudo desta busca, ou pausar <span aria-hidden>›</span>
          </Link>
        </div>
      </details>
    </>
  );
}

function ComoAndou({
  historico,
  teto,
  timeZone,
}: {
  historico: { vistoEm: string; cents: number }[];
  teto: number;
  timeZone: string;
}) {
  if (!historico.length) return null;
  return (
    <section aria-labelledby="andou" className="flex flex-col gap-2">
      <SectionTitle id="andou">Como o preço andou</SectionTitle>
      <PriceChart points={historicoDoTrecho(historico, timeZone)} targetCents={teto} nome="teto" />
      <p className="text-apagado text-sm">O menor preço de cada dia, nos últimos 30 dias.</p>
    </section>
  );
}

/** O preço diante do teto, o conselho com o motivo, e o caminho da compra. */
function OQueFazer({
  preco,
  teto,
  conselho,
  opiniao,
  busca,
}: {
  preco: PrecoVisto | null;
  teto: Teto | undefined;
  conselho: Conselho | null;
  opiniao: Opiniao | null;
  busca: string;
}) {
  const noTeto = Boolean(preco && teto && preco.cents <= nearThreshold(teto));
  // A opinião já diz quanto passou do teto e, dentro dele, o motivo do conselho.
  // Com o ônibus aconselhado, comparar o preço do avião (e dizer "dá para esperar") confunde.
  const opina = Boolean(opiniao?.nivel) && conselho?.tipo !== "onibus";
  const jaExplica = opina && noTeto && Boolean(opiniao?.daParaEsperar);
  return (
    <>
      {preco && teto && (noTeto || !opina) ? <DoTeto cents={preco.cents} teto={teto} /> : null}
      {conselho ? (
        <ConselhoDoTrecho conselho={jaExplica ? { ...conselho, detalhe: null } : conselho} />
      ) : null}
      {opiniao && opina ? <OpiniaoDoPreco opiniao={opiniao} comBase /> : null}
      <Comprar principal={!conselho || conselho.tipo === "comprar"} preco={preco} busca={busca} />
    </>
  );
}

function DoTeto({ cents, teto }: { cents: number; teto: Teto }) {
  const como = tetoEmPalavras(cents, teto);
  const valor = reaisCurtos(teto.target_cents);
  return (
    <p className={como?.dentro ? "text-sucesso font-semibold" : "text-texto-medio"}>
      {como
        ? `${como.texto} de ${valor}`
        : `${reaisCurtos(cents - teto.target_cents)} acima do teto de ${valor}`}
    </p>
  );
}

/** O voo exato, quando a fonte disse o número dele; sem isso, a busca do dia no Google Voos. */
function Comprar({
  preco,
  busca,
  principal,
}: {
  preco: PrecoVisto | null;
  busca: string;
  /** O conselho é comprar: só então o botão é o principal da tela. */
  principal: boolean;
}) {
  const classe = principal ? button.primary : button.secondary;
  const companhia = preco && companhiaDo(preco);
  if (preco?.comprar)
    return (
      <Link href={preco.comprar} className={classe}>
        Comprar{companhia ? ` na ${companhia}` : ""}
      </Link>
    );
  return (
    <a href={busca} target="_blank" rel="noreferrer" className={classe}>
      Procurar no Google Voos <span aria-hidden>↗</span>
    </a>
  );
}

function OutroDia({ preco, visto }: { preco: PrecoVisto; visto: string }) {
  const conteudo = (
    <>
      <span className="flex flex-col">
        <span className="text-texto-forte font-semibold">{porExtenso(preco.date)}</span>{" "}
        <span className="text-apagado text-sm">
          {[preco.time, companhiaDo(preco), visto].filter(Boolean).join(", ")}
        </span>
      </span>{" "}
      <span className="flex items-center gap-2">
        <span className="font-placa text-texto-forte text-3xl font-bold tabular-nums">
          {reaisCurtos(preco.cents)}
        </span>
        {preco.comprar ? (
          <span aria-hidden className="font-placa text-ceu text-xl">
            ›
          </span>
        ) : null}
      </span>
    </>
  );
  const classe = "flex min-h-14 items-center justify-between gap-3 py-3.5";
  return (
    <li>
      {preco.comprar ? (
        <Link
          href={preco.comprar}
          className={`${classe} hover:bg-fundo-sutil -mx-2 rounded-lg px-2`}
        >
          {conteudo}
        </Link>
      ) : (
        <div className={classe}>{conteudo}</div>
      )}
    </li>
  );
}

/** O aviso pode ter sido aberto depois da compra, do "Não viajo" ou da viagem. */
function Resolvido({ qual, dia }: { qual: "ida" | "volta"; dia: string }) {
  return (
    <>
      <h1 className="font-placa text-3xl font-bold">
        {qual === "ida" ? "Ida" : "Volta"} de {ddmm(dia)}
      </h1>
      <div className={`${bloco} flex flex-col items-start gap-3`}>
        <p className="text-texto-forte">Este trecho não falta mais.</p>
        <Link href="/app/viagens" className={button.primary}>
          Ver as viagens
        </Link>
      </div>
    </>
  );
}
