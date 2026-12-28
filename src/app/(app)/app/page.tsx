import { Suspense } from "react";
import { CartaoDeEmbarque } from "@/components/cartao-de-embarque";
import { OfflineSync } from "@/components/offline-sync";
import { Icone, ICONE } from "@/components/icones";
import { Abridor, Esperando } from "@/components/ui";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { cartoesDe } from "@/lib/cartao-de-embarque";
import { capaEm, proximaVirada } from "@/lib/dia-do-voo/capa";
import { voosDoDia } from "@/lib/dia-do-voo/voos";
import { registrarFalha } from "@/lib/falhas";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { offlineSnapshot } from "@/lib/offline";
import { passosDaPessoa } from "@/lib/onboarding-repo";
import { listMonitors } from "@/lib/prices/repo";
import { getProfile } from "@/lib/profiles/repo";
import { nomeDoFeriado } from "@/lib/holidays";
import { loadHolidayContext } from "@/lib/holidays/context";
import type { HolidayEvent } from "@/lib/holidays/types";
import { holidaysNearFlight } from "@/lib/notify/holiday-events";
import { listCredits } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { diaDaLinhaNoInicio, linhaDoInicio } from "@/lib/semanas/compras";
import { comprasDaPessoa, semanasEVolta } from "@/lib/semanas/repo";
import { conselheiro, type Conselheiro } from "@/lib/semanas/conselho";
import { rotinaDe, SEMANAS_DO_INICIO, type Semana } from "@/lib/semanas/semanas";
import type { VoltaAtrasada } from "@/lib/semanas/volta-atrasada";
import { semOsDaRotina, semRepetir } from "@/lib/semanas/tudo-certo-dados";
import { fraseDaPessoa } from "@/lib/semanas/tudo-certo-repo";
import type { TripAlert } from "@/lib/trips/rules";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { utcToLocal } from "@/lib/trips/time";
import { upcomingFlights } from "@/lib/trips/summary";
import { alertasDoInicio, avisos, mudancasDoInicio } from "./_inicio/avisos";
import { CapaDoDia } from "./_inicio/capa-do-dia";
import { Conversa } from "./_inicio/conversa";
import { ContaNova } from "./_inicio/configuracao";
import { Depois } from "./_inicio/depois";
import { PrecisaDeVoce } from "./_inicio/precisa-de-voce";
import { LinhaDasCompras } from "./_inicio/linha-das-compras";
import { ProximaViagem } from "./_inicio/proxima-viagem";
import { TudoCerto } from "./_inicio/tudo-certo";
import { Virada } from "./_inicio/virada";

export const metadata = { title: "Início" };
/** O agente da conversa pode consultar mais de uma vez antes de responder (lib/conversa). */
export const maxDuration = 60;

/**
 * Início (docs/DESIGN.md): o próximo voo com o céu da saída, a frase que diz se está tudo
 * certo (para quem tem rotina), o campo para falar com o app (com a chave da Anthropic
 * cadastrada) e, só quando existe, o que "Precisa de você" e a frase não disse. As semanas
 * ficam em Viagens; os números, em Dinheiro. No dia do voo, a tela é só o voo (`CapaDoDia`),
 * e isto tudo fica recolhido embaixo dele.
 */
export default function AppHome() {
  return (
    <main className="flex flex-col gap-6">
      <Suspense
        fallback={
          <>
            <Topo />
            <Esperando />
          </>
        }
      >
        <Painel />
      </Suspense>
    </main>
  );
}

function Topo() {
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="font-placa text-3xl font-bold">Início</h1>
      {/* No computador, Ajustes fica no menu lateral. */}
      <Link
        href="/app/ajustes"
        aria-label="Ajustes"
        className="bg-ceu-fundo hover:ring-ceu flex h-11 w-11 items-center justify-center rounded-full hover:ring-2 lg:hidden"
      >
        <Icone d={ICONE.ajustes} className="text-ceu" />
      </Link>
    </div>
  );
}

/** O que o Início mostra além das passagens. */
async function carregarResto(userId: string) {
  const [credits, feriados, monitores, integracoes] = await Promise.all([
    listCredits(userId),
    loadHolidayContext(userId),
    listMonitors(userId),
    listIntegrationsPublic(userId),
  ]);
  const falaComOApp = integracoes.some((i) => i.provider === "anthropic");
  return { credits, feriados, monitores, falaComOApp };
}

interface DoInicio {
  userId: string;
  bookings: BookingRow[];
  flights: FlightRow[];
  mudancas: MudancaDeVoo[];
  /** A leitura das mudanças deu certo: sem ela, a frase não aparece. */
  leuMudancas: boolean;
  resto: ReturnType<typeof carregarResto>;
  now: string;
}

/** A cidade de casa só dá nome à comparação ("idas", "voltas"): sem ela, a tela continua. */
async function cidadeDeCasa(userId: string): Promise<string | null> {
  return getProfile(userId)
    .then((p) => p?.home_city ?? null)
    .catch(async (e) => {
      await registrarFalha("inicio:cidade-de-casa", e);
      return null;
    });
}

async function Painel() {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const resto = carregarResto(user.id);
  // Quem espera por ele trata a falha; aqui, só não a deixa solta enquanto isso.
  resto.catch(() => undefined);
  const [{ bookings, flights }, homeCity] = await Promise.all([
    listTrips(user.id),
    cidadeDeCasa(user.id),
  ]);
  const lidas = flights.length ? await mudancasDoInicio(user.id, { bookings, flights }, now) : [];
  const mudancas = lidas ?? [];
  const voos = voosDoDia({ flights, bookings, mudancas, homeCity, now });
  const agora = Date.parse(now);
  const capa = capaEm(voos, agora);
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const doId = new Map(flights.map((f) => [f.id, f]));
  const guardados = voos.flatMap((v) => doId.get(v.id) ?? []);
  const doVoo = (capa && doId.get(capa.voo.id)) || null;
  const naCapa = new Set(capa ? [capa.voo.id, ...capa.depois.map((v) => v.id)] : []);
  const ativos = flights.filter((f) => byId.get(f.booking_id)?.status === "active");
  const cartoes = cartoesDe(capa ? ativos.filter((f) => naCapa.has(f.id)) : ativos, now);
  const props = {
    userId: user.id,
    bookings,
    flights,
    mudancas,
    leuMudancas: lidas !== null,
    resto,
    now,
  };

  return (
    <>
      <OfflineSync snapshot={offlineSnapshot(guardados, byId, now, voos)} />
      <Virada em={proximaVirada(voos, agora)} agora={agora} />
      {capa && doVoo ? <CapaDoDia capa={capa} f={doVoo} cartoes={cartoes} now={now} /> : <Topo />}
      {capa ? null : <Proximo {...props} />}
      {/* Voo muito atrasado: a tela do dia já acabou, mas o cartão guardado segue à mão. */}
      {capa
        ? null
        : cartoes.map((c) => <CartaoDeEmbarque key={c.flightId} trecho={c} soGuardado />)}
      <Suspense fallback={<Esperando />}>
        <Embaixo {...props} doDia={doVoo} />
      </Suspense>
    </>
  );
}

/**
 * O campo de falar e o que vem embaixo: tudo aberto no Início normal, recolhido no dia do
 * voo. O campo fica no mesmo lugar da árvore nos dois casos, para a resposta (e o Desfazer)
 * não sumir quando a própria resposta troca a tela. No dia do voo, uma falha aqui não
 * derruba o voo.
 */
async function Embaixo({ doDia, ...props }: DoInicio & { doDia: FlightRow | null }) {
  const partes = await Promise.all([props.resto, conteudoDoInicio(props, doDia)]).catch(
    async (e) => {
      if (!doDia) throw e;
      await registrarFalha("inicio:embaixo-do-voo", e);
      return null;
    },
  );
  if (!partes)
    return <p className="text-apagado">Não consegui carregar o resto do Início agora.</p>;
  const [{ falaComOApp }, conteudo] = partes;
  if (!props.flights.length) return <ContaNova passos={await passosDaPessoa(props.userId)} />;
  return (
    <>
      {doDia ? null : conteudo?.frase}
      {falaComOApp ? <Conversa /> : null}
      {doDia ? (
        <details className="group">
          <Abridor>Ver o resto do Início</Abridor>
          <div className="flex flex-col gap-6 pt-3">
            {conteudo?.frase}
            {conteudo?.resto}
          </div>
        </details>
      ) : (
        conteudo?.resto
      )}
    </>
  );
}

/** O próximo voo, no alto: não espera o resto do Início, que chega depois. */
function Proximo({ bookings, flights, resto, now }: DoInicio) {
  if (!flights.length) return null;
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const f = upcomingFlights(flights, byId, now)[0];
  if (!f) return <p className="text-apagado">Nenhuma viagem marcada.</p>;
  return (
    <ProximaViagem
      f={f}
      localizador={byId.get(f.booking_id)?.locator ?? null}
      empresa={byId.get(f.booking_id)?.seller ?? null}
      now={now}
      feriado={
        <Suspense fallback={null}>
          <FeriadoPerto resto={resto} f={f} />
        </Suspense>
      }
    />
  );
}

/** Uma falha aqui aparece em `Embaixo`, que lê o mesmo dado: o voo fica na tela. */
async function FeriadoPerto({ resto, f }: { resto: DoInicio["resto"]; f: FlightRow }) {
  const lido = await resto.catch(() => null);
  const texto = lido ? feriadoPerto(lido.feriados.holidays, f) : null;
  return texto ? <p className="text-apagado">{texto}</p> : null;
}

/** A frase e os blocos do Início; no dia do voo, também o feriado perto (o voo já está no alto). */
async function conteudoDoInicio(props: DoInicio, doDia: FlightRow | null) {
  const { feriados } = await props.resto;
  if (!props.flights.length) return null;
  if (doDia) {
    const feriado = feriadoPerto(feriados.holidays, doDia);
    const { frase, resto } = await blocos(props, doDia.id);
    return {
      frase,
      resto: (
        <>
          {feriado ? <p className="text-apagado">{feriado}</p> : null}
          {resto}
        </>
      ),
    };
  }
  const byId = new Map(props.bookings.map((b) => [b.id, b]));
  return await blocos(props, upcomingFlights(props.flights, byId, props.now)[0]?.id ?? null);
}

/** "Perto de Natal": a véspera de feriado muda o que a pessoa faz (aeroporto cheio). */
function feriadoPerto(holidays: HolidayEvent[], f: FlightRow): string | null {
  const nomes = [...new Set(holidaysNearFlight(holidays, f).map(nomeDoFeriado))];
  return nomes.length ? `Perto de ${nomes.join(", ")}` : null;
}

/** A frase, para quem tem rotina. Se a leitura falhar, o Início volta a mostrar as listas. */
async function fraseOuNada(
  p: Omit<DoInicio, "resto" | "leuMudancas"> & {
    semanas: Semana[];
    volta: VoltaAtrasada | null;
    conselhoDe: Conselheiro;
    alerts: TripAlert[];
    timeZone: string;
  },
) {
  return fraseDaPessoa(await createSupabaseServerClient(), p).catch(async (e) => {
    await registrarFalha("inicio:tudo-certo", e);
    return null;
  });
}

/** A linha das compras da semana, no domingo e na segunda. Se falhar, o Início segue sem ela. */
async function comprasOuNada(p: Parameters<typeof comprasDaPessoa>[1]): Promise<string | null> {
  if (!diaDaLinhaNoInicio(p.now, p.timeZone)) return null;
  try {
    const compras = await comprasDaPessoa(await createSupabaseServerClient(), p);
    return compras && linhaDoInicio(compras);
  } catch (e) {
    await registrarFalha("inicio:compras-da-semana", e);
    return null;
  }
}

/** A frase e "Precisa de você"; sem rotina, também as próximas viagens. */
async function blocos(
  { userId, bookings, flights, mudancas, leuMudancas, resto, now }: DoInicio,
  /** O voo que a tela já mostra no alto. */
  noAlto: string | null,
) {
  const { credits, feriados, monitores } = await resto;
  const { profile, holidays } = feriados;
  const homeCity = profile?.home_city ?? null;
  const timeZone = profile?.timezone || DEFAULT_TZ;
  const [todos, rotina, compras] = await Promise.all([
    avisos({
      userId,
      bookings,
      flights,
      credits,
      monitores,
      homeCity,
      holidays,
      proximoId: noAlto,
      mudancas,
      now,
    }),
    semanasEVolta(await createSupabaseServerClient(), {
      userId,
      monitores,
      bookings,
      flights,
      holidays,
      homeCity,
      timeZone,
      now,
      quantas: SEMANAS_DO_INICIO,
    }),
    comprasOuNada({
      userId,
      monitores,
      bookings,
      flights,
      holidays,
      homeCity,
      timeZone,
      now,
    }),
  ]);
  const alerts = alertasDoInicio({ bookings, flights, credits, monitores, homeCity, now });
  const conselhoDe = conselheiro({
    rotina: rotinaDe(monitores, homeCity),
    monitores,
    holidays,
    hoje: utcToLocal(now, timeZone).slice(0, 10),
    timeZone,
  });
  const frase =
    rotina && leuMudancas
      ? await fraseOuNada({
          userId,
          ...rotina,
          conselhoDe,
          alerts,
          mudancas,
          bookings,
          flights,
          now,
          timeZone,
        })
      : null;
  // O problema contado na frase sai da lista; a segunda resposta dele vai junto.
  const daFrase = todos.find((l) => l.key === frase?.jaDisse.problema);
  const daViagem = new Set(semOsDaRotina(alerts, flights, rotina?.adiante ?? []).map((a) => a.key));
  const jaEmViagens = new Set(alerts.map((a) => a.key).filter((k) => !daViagem.has(k)));
  const onibus = (frase?.onibus ?? []).map((l) => ({
    ...l,
    key: `onibus:${l.href}`,
    tipo: "prazo" as const,
    acao: "Ver",
  }));
  const outras = (frase ? semRepetir(todos, alerts, flights, frase.jaDisse) : todos).filter(
    (l) => !jaEmViagens.has(l.key),
  );
  // Problema numa viagem comprada vem antes: são poucas as linhas à vista.
  const ehProblema = (l: { tipo: string }) => l.tipo === "problema";
  const linhas = [...outras.filter(ehProblema), ...onibus, ...outras.filter((l) => !ehProblema(l))];
  const depois = upcomingFlights(flights, new Map(bookings.map((b) => [b.id, b])), now)
    .filter((f) => f.id !== noAlto)
    .slice(0, 4);
  // O teto é o mesmo em toda a rotina; antes de escrevê-la, o da ida ou da volta que falta.
  const daRotina = rotinaDe(monitores, homeCity)?.[frase?.falta?.qual ?? "ida"];
  const teto = monitores.find((m) => m.id === daRotina?.monitores[0].id);
  return {
    frase:
      frase || compras ? (
        <>
          {frase ? <TudoCerto frase={frase} teto={teto} outroMeio={daFrase?.outroMeio} /> : null}
          {compras ? <LinhaDasCompras texto={compras} /> : null}
        </>
      ) : null,
    resto: (
      <>
        <PrecisaDeVoce linhas={linhas} />
        {rotina ? null : <Depois viagens={depois} nota={(f) => feriadoPerto(holidays, f)} />}
      </>
    ),
  };
}
