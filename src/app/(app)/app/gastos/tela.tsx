import Link from "next/link";
import { Abridor, acaoDeLinha, bloco } from "@/components/ui";
import { registrarFalha } from "@/lib/falhas";
import { loadHolidayContext } from "@/lib/holidays/context";
import { addDays } from "@/lib/holidays/dates";
import { carregarComparador } from "@/lib/prices/historico";
import { reaisCurtos } from "@/lib/prices/lista";
import { HISTORICO_DIAS } from "@/lib/prices/opiniao";
import { listMonitors } from "@/lib/prices/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { economiaDoAno } from "@/lib/trips/economia";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import {
  apoioDoMes,
  nomeDoMes,
  rotaLegivel,
  vezes,
  type PassagemSemValor,
} from "@/lib/trips/gastos";
import {
  averageByRoute,
  spendByAirline,
  spendByChannel,
  type spendByMonth,
  spendByTag,
  type SpendLine,
} from "@/lib/trips/reports";
import { formatBRL } from "@/lib/trips/summary";
import { barras } from "@/lib/trips/visual";
import { Grupo, Linha } from "./_partes/linhas";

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

/** Passagens sem valor (issue 120): cada linha abre a tela de editar para preencher. */
export function SemValor({ lista }: { lista: PassagemSemValor[] }) {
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
            href={`/app/passagens/${p.id}?editar=1`}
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

/** A conta é um extra: se a leitura falha, Dinheiro segue sem ela. */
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
export async function Economia(props: DaEconomia) {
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
    <section aria-labelledby="economia" className={bloco}>
      <h2 id="economia" className="font-placa text-texto-forte text-xl font-semibold">
        {totalCents >= 0
          ? `Você economizou ${reaisCurtos(totalCents)} em ${ano}`
          : `Você pagou ${reaisCurtos(-totalCents)} a mais em ${ano}`}
      </h2>
      <details className="group">
        <Abridor>Ver a conta</Abridor>
        <p className="text-texto-medio text-sm">
          Compara o que você pagou com o preço do meio do trecho no dia da compra. Compra sem preços
          vistos que bastem fica fora.
        </p>
        <ul className="divide-fio divide-y">
          {compras.map((c) => (
            <li key={c.id}>
              <Link
                href={`/app/passagens/${c.id}`}
                className="flex min-h-12 flex-wrap items-baseline justify-between gap-x-3 py-3"
              >
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-placa text-texto-forte text-lg font-semibold">
                    {c.rota}
                  </span>
                  <span className="text-apagado text-sm">{c.data}</span>
                </span>
                <span className="text-texto-medio">{c.frase}</span>
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** O detalhe dos gastos: por mês, companhia, canal, etiqueta e trecho. */
export function DetalhesDosGastos({
  bookings,
  flights,
  meses,
}: {
  bookings: BookingRow[];
  flights: FlightRow[];
  meses: ReturnType<typeof spendByMonth>;
}) {
  const dosMeses = barras(meses.map((m) => m.netCents));
  const routes = averageByRoute(bookings, flights);
  return (
    <>
      <Grupo
        id="por-mes"
        titulo="Por mês da compra"
        nota="Inclui passagens canceladas (o dinheiro saiu); reembolsos entram no mês em que foram recebidos; crédito usado sai do mês da compra que ele pagou."
      >
        {meses.map((m, i) => (
          <Linha
            key={m.month}
            barra={dosMeses[i]}
            nome={nomeDoMes(m.month)}
            apoio={apoioDoMes(m)}
            valor={formatBRL(m.netCents)}
          />
        ))}
      </Grupo>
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
