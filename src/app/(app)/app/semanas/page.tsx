import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { acaoDeLinha, Esperando, LinkButton, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { diffDays } from "@/lib/holidays/dates";
import { listMonitors } from "@/lib/prices/repo";
import { semanasDaPessoa } from "@/lib/semanas/repo";
import type { Semana } from "@/lib/semanas/semanas";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { novaComRota } from "@/lib/trips/pendencias";
import { listTrips } from "@/lib/trips/repo";
import { utcToLocal } from "@/lib/trips/time";
import { ListaDeSemanas } from "../_inicio/proximas-semanas";

export const metadata = { title: "Próximas semanas" };

const QUANTAS = 8;

/** Os preços vão até 150 dias à frente (`compras.ts`): o aviso não fala de semana mais longe. */
const DIAS_DO_AVISO = 154;

type Busca = Promise<Record<string, string | string[] | undefined>>;

/**
 * As próximas 8 semanas da rotina: ida e volta compradas ou faltando, com o menor preço. Com
 * `?dia=2027-02-14`, vindo do botão "Não viajo" de um aviso, só a semana desse dia.
 */
export default function SemanasPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="font-placa text-3xl font-bold">Próximas semanas</h1>
      </div>
      <Suspense fallback={<Esperando />}>
        <Semanas busca={searchParams} />
      </Suspense>
    </main>
  );
}

async function Semanas({ busca }: { busca: Busca }) {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const lido = z.iso.date().safeParse((await busca).dia);
  const [{ bookings, flights }, feriados, monitores] = await Promise.all([
    listTrips(user.id),
    loadHolidayContext(user.id),
    listMonitors(user.id),
  ]);
  const homeCity = feriados.profile?.home_city ?? null;
  const timeZone = feriados.profile?.timezone || DEFAULT_TZ;
  const longe = lido.success ? diffDays(utcToLocal(now, timeZone).slice(0, 10), lido.data) : -1;
  // A semana que já começou pode ter o dia do aviso antes de hoje.
  const dia = lido.success && longe > -7 && longe <= DIAS_DO_AVISO ? lido.data : null;
  const semanas = await semanasDaPessoa(await createSupabaseServerClient(), {
    userId: user.id,
    monitores,
    bookings,
    flights,
    holidays: feriados.holidays,
    homeCity,
    timeZone,
    now,
    quantas: dia ? Math.max(QUANTAS, Math.ceil(longe / 7) + 2) : QUANTAS,
  });
  const doAviso = dia && semanas?.find((s) => s.inicio <= dia && dia <= s.fim);
  if (doAviso)
    return (
      <>
        <ListaDeSemanas semanas={[doAviso]} now={now} timeZone={timeZone} marcar aberta />
        <JaComprei semana={doAviso} monitores={monitores} />
        <Link href="/app/semanas" className={`${acaoDeLinha} self-start`}>
          Ver as próximas semanas <span aria-hidden>›</span>
        </Link>
      </>
    );
  if (semanas)
    return (
      <ListaDeSemanas semanas={semanas.slice(0, QUANTAS)} now={now} timeZone={timeZone} marcar />
    );
  return (
    <section className="flex flex-col items-start gap-3">
      <p className="text-texto-medio">
        {homeCity
          ? "Esta tela usa os monitores de preço de toda semana. Crie um para a ida e um para a volta."
          : "Diga a cidade onde você mora para o app saber o que é ida e o que é volta."}
      </p>
      {homeCity ? (
        <LinkButton href="/app/monitor/novo">Novo monitor</LinkButton>
      ) : (
        <LinkButton href="/app/perfil">Abrir o perfil</LinkButton>
      )}
    </section>
  );
}

/** O cadastro da passagem, já com a rota de cada trecho que falta. */
function JaComprei({
  semana,
  monitores,
}: {
  semana: Semana;
  monitores: { id: string; origin: string; destination: string }[];
}) {
  const faltas = (["ida", "volta"] as const).flatMap((qual) => {
    const p = semana[qual];
    const m = p?.tipo === "falta" ? monitores.find((x) => x.id === p.monitorId) : undefined;
    return m ? [{ qual, href: novaComRota(m.origin, m.destination) }] : [];
  });
  if (!faltas.length) return null;
  return (
    <div className="flex flex-wrap gap-x-6">
      {faltas.map(({ qual, href }) => (
        <Link key={qual} href={href} className={acaoDeLinha}>
          Já comprei a {qual}
        </Link>
      ))}
    </div>
  );
}
