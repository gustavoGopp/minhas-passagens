import Link from "next/link";
import { Suspense } from "react";
import { LongWeekends } from "@/components/long-weekends";
import { acaoDeLinha, LinkButton, Esperando } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { dataParaMonitor, lerDia, marcasDoMes } from "@/lib/calendar/dia";
import { MONTH_NAMES } from "@/lib/calendar/grid";
import { getHolidays, nomeDoFeriado, REGIONAL_SOURCE } from "@/lib/holidays";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listOverrides } from "@/lib/holidays/repo";
import { flightLocalDate, holidaysNearFlight } from "@/lib/notify/holiday-events";
import { pendencias } from "@/lib/trips/pendencias";
import { listTrips } from "@/lib/trips/repo";
import { activeFlights, computeAlerts } from "@/lib/trips/rules";
import { BarraDoMes } from "./_partes/barra-do-mes";
import { Grade, Legenda } from "./_partes/grade";
import { FeriadosDoMes, Ocultados, ViagensDoMes } from "./_partes/listas";
import { AdicionarFeriado, PainelDoDia } from "./_partes/painel-do-dia";

export const metadata = { title: "Calendário" };

type Params = Promise<{ ano?: string; mes?: string; dia?: string }>;

/**
 * Calendário (visual A3, docs/DESIGN.md): o mês com a hora de cada viagem dentro do
 * dia; tocar num dia abre o que há nele (`?dia=`). Embaixo, a agenda do mês, os
 * feriados e os próximos feriadões.
 */
export default function CalendarioPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<Esperando />}>
        <Calendario searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Mês e ano pedidos no endereço; o dia aberto manda no mês. */
function mesPedido(params: Awaited<Params>, hoje: string, dia: string | null) {
  if (dia) return { ano: Number(dia.slice(0, 4)), mes: Number(dia.slice(5, 7)) };
  const anoAtual = Number(hoje.slice(0, 4));
  const [a, m] = [Number(params.ano), Number(params.mes)];
  const ano = Number.isInteger(a) && a >= 1900 && a <= 2200 ? a : anoAtual;
  const mes =
    Number.isInteger(m) && m >= 1 && m <= 12 ? m : ano === anoAtual ? Number(hoje.slice(5, 7)) : 1;
  return { ano, mes };
}

async function Calendario({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  const [ctx, overrides, { bookings, flights }, params] = await Promise.all([
    loadHolidayContext(user.id),
    listOverrides(user.id),
    listTrips(user.id),
    searchParams,
  ]);
  const hoje = ctx.today;
  const lido = lerDia(params.dia);
  const dia = lido && "dia" in lido ? lido.dia : null;
  const { ano, mes } = mesPedido(params, hoje, dia);
  const ym = `${ano}-${String(mes).padStart(2, "0")}`;
  const nomeDoMes = MONTH_NAMES[mes - 1].toLowerCase();

  const { prefs } = ctx;
  const eventos = getHolidays(ano, prefs, overrides);
  // Feriados dos anos vizinhos contam para viagens perto da virada do ano.
  const emVolta = [
    ...getHolidays(ano - 1, prefs, overrides),
    ...eventos,
    ...getHolidays(ano + 1, prefs, overrides),
  ];
  const ativos = activeFlights(flights, new Map(bookings.map((b) => [b.id, b])));
  const doMes = ativos.filter((f) => flightLocalDate(f).startsWith(`${ym}-`));
  const problemas = pendencias({
    alerts: computeAlerts({
      bookings,
      flights,
      now: new Date().toISOString(),
      homeCity: ctx.profile?.home_city ?? null,
    }),
    flights,
    credits: [],
    proximoId: null,
    alvos: [],
  });
  const marcas = marcasDoMes({ ano, mes, viagens: ativos, feriados: eventos, problemas });
  const eventosDoMes = eventos.filter(
    (e) => e.date.startsWith(`${ym}-`) || (e.date < `${ym}-01` && e.endDate >= `${ym}-01`),
  );
  const idsSeus = new Map(
    overrides.filter((o) => o.action === "add").map((o) => [`${o.date}|${o.name}`, o.id]),
  );
  const perto = (f: (typeof flights)[number]) => {
    const nomes = [...new Set(holidaysNearFlight(emVolta, f).map(nomeDoFeriado))];
    return nomes.length ? `Perto de ${nomes.join(", ")}` : null;
  };
  const profile = ctx.profile;
  const ufs = [...new Set([profile?.uf, ...(prefs.tambem ?? []).map((l) => l.uf)].filter(Boolean))];
  const quais = [
    ufs.length ? `Nacionais + ${ufs.join(" + ")}` : "Só nacionais",
    prefs.tambem?.length
      ? " + cidades da sua rotina"
      : profile?.holiday_city
        ? " + sua cidade"
        : "",
    profile?.show_jewish_holidays ? " + judaicos" : "",
    profile?.show_christian_holidays ? " + cristãos" : "",
  ].join("");

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Calendário</h1>
        {ym !== hoje.slice(0, 7) || dia ? (
          <LinkButton href="/app/calendario" variant="secondary">
            Hoje
          </LinkButton>
        ) : null}
      </div>
      {lido && "erro" in lido ? (
        <p role="alert" className="text-erro">
          {lido.erro}
        </p>
      ) : null}
      <section aria-labelledby="mes-titulo" className="flex flex-col gap-3">
        <BarraDoMes ano={ano} mes={mes} />
        <Grade ano={ano} mes={mes} hoje={hoje} aberto={dia} marcas={marcas} />
        <Legenda />
        {dia ? null : (
          <>
            <p className="text-apagado text-sm">Escolha um dia para ver o que há nele.</p>
            <AdicionarFeriado data={`${ym}-01`} />
          </>
        )}
      </section>
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-2 lg:items-start">
        {dia ? (
          <PainelDoDia
            key={dia}
            dia={dia}
            viagens={doMes.filter((f) => flightLocalDate(f) === dia)}
            feriados={eventos.filter((e) => e.date <= dia && e.endDate >= dia)}
            idsSeus={idsSeus}
            problema={problemas.find((p) => p.key === `dia:${dia}`)}
            perto={perto}
            podeMonitorar={dataParaMonitor(dia, hoje) !== null}
          />
        ) : null}
        <ViagensDoMes nomeDoMes={nomeDoMes} viagens={doMes} />
        <FeriadosDoMes nomeDoMes={nomeDoMes} eventos={eventosDoMes} quais={quais} />
        {ano === Number(hoje.slice(0, 4)) ? <LongWeekends items={ctx.longWeekends} /> : null}
      </div>
      <Ocultados
        ano={ano}
        itens={overrides.filter((o) => o.action === "hide" && o.date.startsWith(`${ano}-`))}
      />
      <Link href="/app/calendario/celular" className={`${acaoDeLinha} self-start`}>
        Ver os voos no calendário do celular <span aria-hidden>›</span>
      </Link>
      <p className="text-apagado text-sm">
        Feriados estaduais e municipais: {REGIONAL_SOURCE}. Pontos facultativos federais mudam por
        portaria a cada ano; confira com seu empregador.
      </p>
      {/* No celular, o dia aberto fica preso embaixo: este espaço deixa rolar o resto acima dele. */}
      {dia ? <div aria-hidden className="h-[55dvh] lg:hidden" /> : null}
    </>
  );
}
