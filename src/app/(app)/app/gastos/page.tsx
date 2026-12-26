import Link from "next/link";
import { Suspense } from "react";
import { Esperando, acaoDeLinha, LinkButton } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { loadHolidayContext } from "@/lib/holidays/context";
import { addDays } from "@/lib/holidays/dates";
import { carregarComparador } from "@/lib/prices/historico";
import { reaisCurtos } from "@/lib/prices/lista";
import { HISTORICO_DIAS } from "@/lib/prices/opiniao";
import { listMonitors } from "@/lib/prices/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listCreditUses, listCredits } from "@/lib/trips/credits-repo";
import { economiaDoAno } from "@/lib/trips/economia";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import {
  apoioDoMes,
  foraDaSoma,
  nomeDoMes,
  passagensSemValor,
  resumoDoAno,
  rotaLegivel,
  semValorDoAno,
  vezes,
  type PassagemSemValor,
} from "@/lib/trips/gastos";
import {
  averageByRoute,
  spendByAirline,
  spendByChannel,
  spendByMonth,
  spendByTag,
  type SpendLine,
  otherCurrencyTotals,
} from "@/lib/trips/reports";
import { listTrips } from "@/lib/trips/repo";
import { formatBRL } from "@/lib/trips/summary";
import { barras, mesesDoGrafico } from "@/lib/trips/visual";
import { utcToLocal } from "@/lib/trips/time";
import { Colunas } from "./_partes/colunas";
import { Grupo, Linha } from "./_partes/linhas";

export const metadata = { title: "Gastos" };

/**
 * Gastos (docs/DESIGN.md): o total do ano em destaque, o único bloco com
 * fundo próprio; depois os meses, as companhias, os canais e as rotas em linhas.
 */
export default function GastosPage() {
  return (
    <main className="flex flex-col gap-6">
      <h1 className="font-placa text-3xl font-bold">Gastos</h1>
      <Suspense fallback={<Esperando />}>
        <Reports />
      </Suspense>
    </main>
  );
}

function Grupos({
  id,
  titulo,
  lines,
  nota,
}: {
  id: string;
  titulo: string;
  lines: SpendLine[];
  nota?: string;
}) {
  if (!lines.length) return null;
  const larguras = barras(lines.map((l) => l.cents));
  return (
    <Grupo id={id} titulo={titulo} nota={nota}>
      {lines.map((l, i) => (
        <Linha
          key={l.label}
          barra={larguras[i]}
          nome={l.label}
          apoio={vezes(l.count, "passagem", "passagens")}
          valor={formatBRL(l.cents)}
          apoioDoValor={l.miles ? `${l.miles.toLocaleString("pt-BR")} milhas` : undefined}
        />
      ))}
    </Grupo>
  );
}

function DoAno({ ano, resumo }: { ano: string; resumo: ReturnType<typeof resumoDoAno> }) {
  return (
    <section
      aria-labelledby="do-ano"
      className="bg-superficie flex flex-col gap-1 rounded-2xl p-4 sm:p-5"
    >
      <h2 id="do-ano" className="font-placa text-apagado text-base font-semibold">
        Em {ano}
      </h2>
      {resumo ? (
        <>
          <p className="font-placa text-texto-forte text-6xl leading-none font-bold tracking-tight tabular-nums">
            {formatBRL(resumo.liquidoCents)}
          </p>
          <p className="text-texto-medio">{resumo.apoio}</p>
          {semValorDoAno(resumo) ? (
            <p className="text-texto-medio">
              {semValorDoAno(resumo)}{" "}
              <a className="text-texto-forte underline" href="#sem-valor">
                Ver quais
              </a>
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-texto-medio">Nenhuma compra neste ano ainda.</p>
      )}
    </section>
  );
}

/** Passagens sem valor (issue 120): cada linha abre a tela de editar para preencher. */
function SemValor({ lista }: { lista: PassagemSemValor[] }) {
  if (!lista.length) return null;
  return (
    <Grupo
      id="sem-valor"
      titulo="Passagens sem valor"
      nota="Ficam fora das somas até você preencher o valor pago (ou as taxas, se foi com milhas)."
    >
      {lista.map((p) => (
        <li key={p.id}>
          <Link
            href={`/app/passagens/${p.id}/editar`}
            className="flex min-h-12 items-start justify-between gap-3 py-3"
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-placa text-texto-forte text-lg font-semibold">
                {p.rota || p.companhia}
              </span>
              <span className="text-apagado text-sm">
                {[p.data, p.rota ? p.companhia : ""].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className={acaoDeLinha}>
              Preencher <span aria-hidden>›</span>
            </span>
          </Link>
        </li>
      ))}
    </Grupo>
  );
}

interface DaEconomia {
  userId: string;
  ano: string;
  bookings: BookingRow[];
  flights: FlightRow[];
}

/** A conta é um extra: se a leitura falha, Gastos segue sem ela. */
async function lerEconomia({ userId, ano, bookings, flights }: DaEconomia) {
  try {
    const [supabase, monitores, ctx] = await Promise.all([
      createSupabaseServerClient(),
      listMonitors(userId),
      loadHolidayContext(userId),
    ]);
    if (!monitores.length) return null;
    const comparador = await carregarComparador(supabase, userId, {
      // Monitor pausado (o de datas para sozinho quando elas passam) ainda diz os horários da época.
      monitores: monitores.map((m) => ({ ...m, active: true })),
      ctx,
      desde: addDays(`${ano}-01-01`, -HISTORICO_DIAS),
    });
    return comparador && economiaDoAno(ano, bookings, flights, comparador);
  } catch (e) {
    await registrarFalha("gastos:economia", e);
    return null;
  }
}

/** Quanto as compras do ano ficaram abaixo (ou acima) do preço do meio de cada trecho. */
async function Economia(props: DaEconomia) {
  const economia = await lerEconomia(props);
  if (!economia) return null;
  const { totalCents, compras } = economia;
  const { ano } = props;
  if (!compras.length)
    return (
      <p className="text-texto-medio text-sm">
        Economia: ainda não dá para dizer. Nenhuma compra de {ano} tem preços vistos que bastem para
        comparar.
      </p>
    );
  return (
    <Grupo
      id="economia"
      titulo={
        totalCents >= 0
          ? `Você economizou ${reaisCurtos(totalCents)} em ${ano}`
          : `Você pagou ${reaisCurtos(-totalCents)} a mais em ${ano}`
      }
      nota="Compara o que você pagou com o preço do meio do trecho no dia da compra. Compra sem preços vistos que bastem fica fora."
    >
      {compras.map((c) => (
        <li key={c.id}>
          <Link
            href={`/app/passagens/${c.id}`}
            className="flex min-h-12 flex-wrap items-baseline justify-between gap-x-3 py-3"
          >
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-placa text-texto-forte text-lg font-semibold">{c.rota}</span>
              <span className="text-apagado text-sm">{c.data}</span>
            </span>
            <span className="text-texto-medio">{c.frase}</span>
          </Link>
        </li>
      ))}
    </Grupo>
  );
}

async function Reports() {
  const user = await getCurrentUser();
  const [{ bookings, flights }, credits, usos] = await Promise.all([
    listTrips(user.id),
    listCredits(user.id),
    listCreditUses(user.id),
  ]);
  if (!bookings.length)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-texto-medio">Cadastre passagens para ver quanto gastou.</p>
        <LinkButton href="/app/passagens/nova">Nova passagem</LinkButton>
      </div>
    );
  const months = spendByMonth(bookings, credits, usos).slice(0, 12);
  const grafico = mesesDoGrafico(months);
  const dosMeses = barras(months.map((m) => m.netCents));
  const routes = averageByRoute(bookings, flights);
  const fora = foraDaSoma(otherCurrencyTotals(bookings));
  const ano = utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 4);
  return (
    <>
      <DoAno ano={ano} resumo={resumoDoAno(months, ano)} />
      <Suspense fallback={null}>
        <Economia userId={user.id} ano={ano} bookings={bookings} flights={flights} />
      </Suspense>
      {fora ? <p className="text-texto-medio text-sm">{fora}</p> : null}
      <Grupo
        id="por-mes"
        titulo="Por mês da compra"
        desenho={grafico.length ? <Colunas meses={grafico} /> : null}
        nota="Inclui passagens canceladas (o dinheiro saiu); reembolsos entram no mês em que foram recebidos; crédito usado sai do mês da compra que ele pagou."
      >
        {months.map((m, i) => (
          <Linha
            key={m.month}
            barra={dosMeses[i]}
            nome={nomeDoMes(m.month)}
            apoio={apoioDoMes(m)}
            valor={formatBRL(m.netCents)}
          />
        ))}
      </Grupo>
      <SemValor lista={passagensSemValor(bookings, flights)} />
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2 lg:items-start">
        <Grupos
          id="por-companhia"
          titulo="Por companhia"
          lines={spendByAirline(bookings)}
          nota="Não conta passagens canceladas."
        />
        <Grupos id="por-canal" titulo="Por canal de compra" lines={spendByChannel(bookings)} />
        <Grupos id="pessoal-trabalho" titulo="Pessoal e trabalho" lines={spendByTag(bookings)} />
        {routes.length ? (
          <Grupo
            id="por-trecho"
            titulo="Preço médio por trecho"
            nota="Valor da reserva dividido igualmente entre os trechos; emissões com milhas ficam de fora."
          >
            {routes.map((r) => (
              <Linha
                key={`${r.route}|${r.onibus ? "onibus" : "voo"}`}
                placa
                nome={r.onibus ? `${rotaLegivel(r.route)}, ônibus` : rotaLegivel(r.route)}
                apoio={vezes(r.legs, "trecho", "trechos")}
                valor={formatBRL(r.avgCents)}
              />
            ))}
          </Grupo>
        ) : null}
      </div>
    </>
  );
}
