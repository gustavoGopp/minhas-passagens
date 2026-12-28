import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import { getHolidays } from "@/lib/holidays";
import type { HolidayContext } from "@/lib/holidays/context";
import { addDays } from "@/lib/holidays/dates";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { exigir } from "@/lib/supabase/exigir";
import { nearHolidayDates, nearThreshold } from "./alerts";
import {
  alvoParaOTeto,
  doTrecho,
  precosDoTrecho,
  quemMuda,
  tetoDoTrecho,
  type LinhaDoGoogle,
  type LinhaObservada,
  type MonitorDoTrecho,
  type Trecho,
} from "./historico-do-trecho";
import { noHorarioSchema } from "./rotina-no-google";
import {
  HISTORICO_DIAS,
  opinar,
  perguntaDoTeto,
  resumirHistorico,
  type Historico,
  type Opiniao,
  type PerguntaDoTeto,
  type PrecoGuardado,
  type RespostaDoTeto,
} from "./opiniao";

/** O máximo que o Supabase devolve por leitura. */
const POR_LEITURA = 1000;
const ORIGEM_DA_FALHA = "precos:historico";

const aeroporto = z.string().transform((s) => s.trim());
const voosSchema = z
  .array(z.object({ hora: z.string(), centavos: z.number(), paradas: z.number() }))
  .nullable();
const googleSchema = z.object({
  origin: aeroporto,
  destination: aeroporto,
  flight_date: z.string(),
  visto_em: z.string(),
  voos: voosSchema,
  voos_com_conexao: voosSchema,
  no_horario: noHorarioSchema.nullable(),
}) satisfies z.ZodType<LinhaDoGoogle>;
const observadaSchema = z.object({
  origin: aeroporto.nullable(),
  destination: aeroporto.nullable(),
  flight_date: z.string(),
  departs_local: z.string(),
  price_cents: z.coerce.number(),
  transfers: z.number(),
  near_holiday: z.boolean(),
  observed_at: z.string(),
}) satisfies z.ZodType<LinhaObservada>;

/** O que as telas perguntam ao histórico. */
export interface Comparador {
  opiniao(p: {
    trecho: Trecho;
    data: string;
    cents: number;
    tetoCents: number;
    confirmado: boolean;
    podeComprar?: boolean;
  }): Opiniao;
  /** O histórico do trecho como estava no dia; sem o dia, hoje. */
  historico(trecho: Trecho, dia?: string): Historico;
  precos(trecho: Trecho): PrecoGuardado[];
  pertoDeFeriado(data: string): boolean;
}

type Ctx = Pick<HolidayContext, "holidays" | "today" | "prefs">;

async function lerAteOFim<T>(
  ler: (
    de: number,
    ate: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const linhas: T[] = [];
  for (;;) {
    const lidas = exigir(
      await ler(linhas.length, linhas.length + POR_LEITURA - 1),
      "Falha ao ler o histórico de preços",
    );
    linhas.push(...(lidas ?? []));
    if ((lidas ?? []).length < POR_LEITURA) return linhas;
  }
}

/**
 * O histórico dos trechos da pessoa, com o cliente dela. As checagens guardam os preços do
 * Google por 180 dias e já existiam antes de `google_do_dia`: valem as duas, sem repetir.
 * A opinião é um extra: se a leitura falha, a tela segue sem ela (`null`).
 */
export async function carregarComparador(
  client: SupabaseClient,
  userId: string,
  { monitores, ctx, desde }: { monitores: MonitorDoTrecho[]; ctx: Ctx; desde?: string },
): Promise<Comparador | null> {
  const inicio = desde ?? addDays(ctx.today, -HISTORICO_DIAS);
  try {
    const [google, observadas] = await Promise.all([
      lerAteOFim((de, ate) =>
        client
          .from("google_do_dia")
          .select("origin, destination, flight_date, visto_em, voos, voos_com_conexao, no_horario")
          .eq("user_id", userId)
          .gte("visto_em", inicio)
          .or("voos.not.is.null,voos_com_conexao.not.is.null,no_horario.not.is.null")
          .order("id")
          .range(de, ate),
      ),
      lerAteOFim((de, ate) =>
        client
          .from("price_observations")
          .select(
            "origin, destination, flight_date, departs_local, price_cents, transfers, near_holiday, observed_at",
          )
          .eq("user_id", userId)
          .eq("provider", "serpapi")
          .gte("observed_at", `${inicio}T00:00:00Z`)
          .order("id")
          .range(de, ate),
      ),
    ]);
    // Os feriados da tela começam em janeiro deste ano; o histórico pode ser do ano passado.
    const anoPassado = Number(ctx.today.slice(0, 4)) - 1;
    const holidays = [...getHolidays(anoPassado, ctx.prefs), ...ctx.holidays];
    const lido = {
      google: z.array(googleSchema).parse(google),
      observadas: z.array(observadaSchema).parse(observadas),
      monitores,
      holidays,
    };
    const guardados = new Map<string, PrecoGuardado[]>();
    const resumos = new Map<string, Historico>();
    const precos = (t: Trecho) => {
      const chave = `${t.origin}-${t.destination}`;
      const lista = guardados.get(chave) ?? precosDoTrecho(t, lido);
      guardados.set(chave, lista);
      return lista;
    };
    const historico = (t: Trecho, dia = ctx.today) => {
      const chave = `${t.origin}-${t.destination}-${dia}`;
      const resumo = resumos.get(chave) ?? resumirHistorico(precos(t), dia);
      resumos.set(chave, resumo);
      return resumo;
    };
    const pertoDeFeriado = (data: string) => nearHolidayDates([data], holidays).size > 0;
    return {
      precos,
      historico,
      pertoDeFeriado,
      opiniao: ({ trecho, data, ...p }) =>
        opinar({
          ...p,
          data,
          hoje: ctx.today,
          pertoDeFeriado: pertoDeFeriado(data),
          historico: historico(trecho),
        }),
    };
  } catch (e) {
    await registrarFalha(ORIGEM_DA_FALHA, e);
    return null;
  }
}

const respostaSchema = z.object({
  origin: aeroporto,
  destination: aeroporto,
  pergunta: z.enum(["baixar", "subir"]),
  aceitou: z.boolean(),
  created_at: z.string(),
});

export interface PerguntaDoTrecho extends PerguntaDoTeto, Trecho {
  tetoCents: number;
}

/** As perguntas sobre o teto que valem hoje, uma por trecho no máximo; se a leitura falha, nenhuma. */
export async function perguntasDoTeto(
  ...args: Parameters<typeof lerPerguntas>
): Promise<PerguntaDoTrecho[]> {
  try {
    return await lerPerguntas(...args);
  } catch (e) {
    await registrarFalha(ORIGEM_DA_FALHA, e);
    return [];
  }
}

async function lerPerguntas(
  client: SupabaseClient,
  userId: string,
  {
    monitores,
    ctx,
    comparador,
  }: { monitores: MonitorDoTrecho[]; ctx: Ctx; comparador: Comparador },
): Promise<PerguntaDoTrecho[]> {
  const lidas = await client
    .from("respostas_do_teto")
    .select("origin, destination, pergunta, aceitou, created_at")
    .eq("user_id", userId)
    .gte("created_at", `${addDays(ctx.today, -HISTORICO_DIAS - 2)}T00:00:00Z`)
    .order("created_at", { ascending: false })
    .limit(POR_LEITURA);
  const respostas = z
    .array(respostaSchema)
    .parse(exigir(lidas, "Falha ao ler as respostas do teto"));
  const trechos = new Map(
    monitores.map((m) => [
      `${m.origin}-${m.destination}`,
      { origin: m.origin, destination: m.destination },
    ]),
  );
  return [...trechos.values()].flatMap((t) => {
    const teto = tetoDoTrecho(doTrecho(t, monitores));
    const pergunta =
      teto &&
      perguntaDoTeto({
        precos: comparador.precos(t),
        hoje: ctx.today,
        tetoCents: teto,
        respostas: doTrecho(t, respostas).map((r): RespostaDoTeto => ({
          ...r,
          dia: utcToLocal(r.created_at, DEFAULT_TZ).slice(0, 10),
        })),
      });
    return pergunta ? [{ ...pergunta, ...t, tetoCents: teto }] : [];
  });
}

/**
 * Guarda a resposta e, no sim, muda o teto dos monitores do trecho (`quemMuda`). Os valores são os da pergunta refeita agora no servidor, nunca os do navegador.
 */
export async function responderAoTeto(
  client: SupabaseClient,
  userId: string,
  p: PerguntaDoTrecho,
  aceitou: boolean,
  monitores: MonitorDoTrecho[],
): Promise<void> {
  if (aceitou) {
    const alvos = quemMuda(doTrecho(p, monitores), p.pergunta, p.sugeridoCents).map((m) => ({
      id: m.id,
      cents: alvoParaOTeto(m, p.sugeridoCents),
    }));
    if (!alvos.length || alvos.some((a) => a.cents <= 0))
      throw new Error("Nenhum preço-alvo possível para o teto pedido.");
    for (const { id, cents } of alvos)
      exigir(
        await client
          .from("price_monitors")
          .update({ target_cents: cents })
          .eq("user_id", userId)
          .eq("id", id),
        "Falha ao mudar o teto",
      );
  }
  exigir(
    await client.from("respostas_do_teto").insert({
      user_id: userId,
      origin: p.origin,
      destination: p.destination,
      pergunta: p.pergunta,
      teto_cents: p.tetoCents,
      sugerido_cents: p.sugeridoCents,
      aceitou,
    }),
    "Falha ao guardar a resposta do teto",
  );
}

/** O teto que vale para um preço: o do monitor que o viu ou, sem ele, o do trecho. */
export function tetoPara(
  monitores: MonitorDoTrecho[],
  t: Trecho,
  monitorId: string | null,
): number | null {
  const m = doTrecho(t, monitores).find((x) => x.id === monitorId);
  return m ? nearThreshold(m) : tetoDoTrecho(doTrecho(t, monitores));
}
