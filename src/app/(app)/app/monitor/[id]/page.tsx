import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PriceChart } from "@/components/price-chart";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { Abridor, bloco, Esperando, Estado, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import type { Signal } from "@/lib/prices/alerts";
import { googleFlightsUrlFor } from "@/lib/prices/buy-link";
import { alvoEmPalavras, frequenciaEmPalavras } from "@/lib/prices/detalhe";
import { datasParaChecar } from "@/lib/prices/formulario";
import { nearThreshold } from "@/lib/prices/alerts";
import { carregarComparador } from "@/lib/prices/historico";
import { linhaDoMonitor } from "@/lib/prices/lista";
import { erroDaChecagem } from "../erro-da-checagem";
import { datasComOnibus } from "@/lib/prices/onibus-no-dia";
import {
  getMonitor,
  listChecks,
  listMonitors,
  listObservations,
  precosDasChecagens,
  type MonitorRow,
} from "@/lib/prices/repo";
import { describeRule } from "@/lib/prices/rule";
import { chartSeries } from "@/lib/prices/trend";
import { aindaVaiSair, ultimoPreco } from "@/lib/prices/ultimo-preco";
import { jaPassou } from "@/lib/prices/vencidos";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTrips } from "@/lib/trips/repo";
import { Acoes, Apagar } from "./_partes/acoes";
import { Avisos, type Aviso } from "./_partes/avisos";
import { cabecalhoDoMonitor } from "./_partes/cabecalho";
import { MaisBarato, PrecosPorData, type PrecoDoDia } from "./_partes/precos";
import { precosAgoraEmPalavras } from "./_partes/precos-agora";
import { Situacao } from "./_partes/situacao";

export const metadata = { title: "Monitor" };

export default function MonitorDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="flex flex-col gap-6">
      <Voltar solto href="/app/monitor">
        Preços
      </Voltar>
      <AvisoDoEndereco busca={searchParams} tipo="monitor" parametro="salvo" />
      <Suspense fallback={<Esperando />}>
        <Detalhe params={params} />
      </Suspense>
    </main>
  );
}

/** Os últimos avisos de preço do monitor. */
async function avisosDo(id: string): Promise<Aviso[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("price_alerts")
    .select("id, flight_date, departs_local, price_cents, signals, sent_at, channels, last_error")
    .eq("monitor_id", id)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw new Error(`Falha ao ler avisos: ${error.message}`);
  return (data ?? []).map((a) => ({
    id: String(a.id),
    flight_date: String(a.flight_date),
    departs_local: String(a.departs_local),
    price_cents: Number(a.price_cents),
    signals: (a.signals ?? []) as Signal[],
    sent_at: a.sent_at ? String(a.sent_at) : null,
    channels: (a.channels ?? []) as string[],
    last_error: a.last_error ?? null,
  }));
}

/** Um preço por data (o menor de cada uma), com o link de compra e o ônibus do dia. */
async function precosPorData(
  userId: string,
  m: MonitorRow,
  checkId: string | undefined,
  now: string,
) {
  if (!checkId) return [];
  const [obs, trips] = await Promise.all([
    listObservations(userId, m.id, checkId),
    listTrips(userId),
  ]);
  const situacao = new Map(trips.bookings.map((b) => [b.id, b.status]));
  const onibus = datasComOnibus(
    trips.flights.map((f) => ({ ...f, status: situacao.get(f.booking_id) ?? "" })),
    m,
    now,
  );
  const porData = new Map<string, PrecoDoDia>();
  for (const o of obs) {
    if (porData.has(o.flight_date) || !aindaVaiSair(o.departs_local, m.origin, now)) continue;
    const url = googleFlightsUrlFor({
      bookingUrl: o.booking_url,
      origin: m.origin,
      destination: m.destination,
      date: o.flight_date,
    });
    porData.set(o.flight_date, { o, url, onibus: onibus.has(o.flight_date) });
  }
  return [...porData.values()];
}

async function Detalhe({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // As checagens só dependem do id do endereço: vão junto com o primeiro lote (uma espera a menos).
  const [m, ctx, integrations, checks, monitores] = await Promise.all([
    getMonitor(user.id, id),
    loadHolidayContext(user.id, 52),
    listIntegrationsPublic(user.id),
    listChecks(user.id, [id], 90),
    listMonitors(user.id),
  ]);
  if (!m) notFound();
  const tz = ctx.profile?.timezone ?? "America/Sao_Paulo";
  const ok = checks.filter((c) => !c.error);
  const now = new Date().toISOString();
  const checagens = ok.slice(0, 2);
  const [precos, avisos, vistos, comparador] = await Promise.all([
    precosPorData(user.id, m, ok[0]?.id, now),
    avisosDo(id),
    precosDasChecagens(
      user.id,
      checagens.map((c) => c.id),
    ),
    carregarComparador(await createSupabaseServerClient(), user.id, { monitores, ctx }),
  ]);
  const { ultima, maisBarato } = ultimoPreco({ checagens, precos: vistos, origin: m.origin, now });
  const barato = [...precos].sort((a, b) => a.o.price_cents - b.o.price_cents)[0];
  const opiniao =
    barato && comparador && m.active
      ? comparador.opiniao({
          trecho: m,
          data: barato.o.flight_date,
          cents: barato.o.price_cents,
          tetoCents: nearThreshold(m),
          confirmado: barato.o.provider === "serpapi",
        })
      : null;
  const datas = datasParaChecar({
    rule: m.rule,
    horizonWeeks: m.horizon_weeks,
    frequency: m.frequency,
    provider: m.provider,
    today: ctx.today,
    holidays: ctx.holidays,
  });
  const vencido = jaPassou(m.rule, ctx.today);
  const linha = linhaDoMonitor({
    monitor: { ...m, last_error: erroDaChecagem(m.last_error) },
    temChave: integrations.some((i) => i.provider === m.provider),
    datas: datas.n,
    jaPassou: vencido,
    ultima,
    maisBarato: maisBarato
      ? {
          data: maisBarato.flight_date,
          hora: maisBarato.departs_local.slice(11, 16),
          companhia: maisBarato.airline,
        }
      : null,
  });

  const topo = cabecalhoDoMonitor(linha, m, describeRule(m.rule));

  return (
    <>
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-placa text-3xl font-bold">{linha.titulo}</h1>
          <p className="text-apagado text-sm">{topo.subtitulo}</p>
        </div>
        <div className={`${bloco} flex flex-col gap-1`}>
          <Situacao linha={{ ...linha, apoio: topo.apoio }} />
          <p className="text-texto-medio pt-1 text-sm">{alvoEmPalavras(m)}</p>
          {datas.problema ? <Estado tom="confira">{datas.texto}</Estado> : null}
          <details className="group">
            <Abridor>Quando este monitor checa</Abridor>
            <div className="text-texto-medio flex flex-col gap-1 text-sm">
              <p>{frequenciaEmPalavras(m, tz)}</p>
              {datas.problema ? null : <p>{datas.texto}</p>}
            </div>
          </details>
        </div>
      </header>
      <Acoes id={id} ativo={m.active} vencido={vencido} />

      <section aria-labelledby="ultima" className="flex flex-col gap-2">
        <SectionTitle id="ultima">Preços agora</SectionTitle>
        <p className="text-apagado text-sm">
          {precosAgoraEmPalavras(
            {
              falhou: Boolean(m.last_error),
              checadoEm: m.last_checked_at,
              ultimaComPreco: ok[0] ?? null,
              jaPartiram: Boolean(ultima?.jaPartiram),
            },
            tz,
          )}
        </p>
        {barato ? <MaisBarato p={barato} opiniao={opiniao} /> : null}
      </section>
      {precos.length ? <PrecosPorData precos={precos} alvo={m.target_cents} /> : null}

      <section aria-labelledby="historico" className="flex flex-col gap-2">
        <SectionTitle id="historico">Menor preço a cada checagem</SectionTitle>
        <PriceChart points={chartSeries(checks)} targetCents={m.target_cents} />
      </section>
      <Avisos avisos={avisos} />
      <Apagar id={id} vencido={vencido} />
    </>
  );
}
