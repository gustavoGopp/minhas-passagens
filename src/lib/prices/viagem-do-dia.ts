import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import { weekday } from "@/lib/holidays/dates";
import type { HolidayEvent } from "@/lib/holidays/types";
import { voosDaRotina } from "@/lib/semanas/repo";
import { datasSemViagem } from "@/lib/semanas/sem-aviso";
import { lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { proximasSemanas, rotinaDe } from "@/lib/semanas/semanas";
import { exigir } from "@/lib/supabase/exigir";
import { A_ESPERA, CAL_DE_DIAS, TABELA_DO_GOOGLE } from "./calendario";
import { emUso } from "@/lib/trips/sem-uso";
import { expandRule } from "./rule";
import type { MonitorRule } from "./types";
import {
  chaveDaData,
  comAlvo,
  escolherViagem,
  lerMarcaPerto,
  marcaPerto,
  naFaixaProxima,
  viagensDeOnibus,
  type ViagemProxima,
  type Vista,
} from "./viagens-proximas";

// A parte de banco da regra "uma viagem próxima por dia": junta as viagens da pessoa,
// escolhe a de hoje e deixa as datas "à espera" do monitor que vai buscar. A busca e a
// conta das 240 do mês são as mesmas das datas distantes (calendario-piloto.ts).

const FUSO = "America/Sao_Paulo";
/** Semanas que cobrem os 60 dias, com a que já começou. */
const SEMANAS = Math.ceil(CAL_DE_DIAS / 7) + 1;

export interface MonitorDaViagem {
  id: string;
  origin: string;
  destination: string;
  rule: MonitorRule;
  horizon_weeks: number;
  frequency: string;
  created_at: string;
  active: boolean;
}

interface Entrada {
  client: SupabaseClient;
  userId: string;
  /** Todos os do Travelpayouts, com os pausados (as buscas antigas podem ser deles). */
  monitores: MonitorDaViagem[];
  holidays: HolidayEvent[];
  now: string;
  today: string;
}

/** As viagens com ônibus e as da rotina que faltam comprar. */
async function viagensDaPessoa(e: Entrada, ativos: MonitorDaViagem[]): Promise<ViagemProxima[]> {
  const { client, userId, now, holidays } = e;
  const [flights, marcas, perfil] = await Promise.all([
    voosDaRotina(client, userId, now),
    lerMarcas(client, userId),
    client.from("profiles").select("home_city, timezone").eq("id", userId).maybeSingle(),
  ]);
  exigir(perfil, "Falha ao ler o perfil");
  const trechos = flights.map((f) => ({ ...f, status: f.bookings.status }));
  const onibus = viagensDeOnibus(trechos);
  const rotina = rotinaDe(ativos, (perfil.data?.home_city as string | null | undefined) ?? null);
  const semanas = rotina
    ? proximasSemanas({
        rotina,
        bookings: flights.map((f) => f.bookings),
        flights,
        precos: [],
        holidays,
        marcas,
        now,
        timeZone: (perfil.data?.timezone as string | null | undefined) || FUSO,
        quantas: SEMANAS,
      })
    : [];
  const faltam = semanas.flatMap((s) =>
    (["ida", "volta"] as const).flatMap((qual) => {
      const [perna, sentido] = [s[qual], rotina?.[qual]];
      if (perna?.tipo !== "falta" || !sentido) return [];
      const { origin, destination } = sentido;
      return [{ origin, destination, datas: perna.datas }];
    }),
  );
  // Semana marcada "Não viajo" não é olhada, nem com ônibus comprado.
  return [...onibus, ...faltam].filter((v) => {
    const fora = datasSemViagem({ rotina, voos: flights.filter(emUso), marcas, rota: v });
    return !v.datas.some((d) => fora.has(d));
  });
}

const linhasSchema = z.array(
  z.object({
    monitor_id: z.string(),
    round_date: z.string(),
    range_start: z.string(),
    fields: z.string().nullable(),
    error: z.string().nullable(),
  }),
);

/** As buscas de viagem próxima dos dias anteriores, para voos que ainda vão sair. */
async function vistasAntes(e: Entrada): Promise<Vista[]> {
  const lidas = await e.client
    .from(TABELA_DO_GOOGLE)
    .select("monitor_id, round_date, range_start, fields, error")
    .eq("user_id", e.userId)
    .like("fields", `${marcaPerto(null)}%`)
    .gt("range_start", e.today)
    .lt("round_date", e.today)
    .order("round_date", { ascending: false })
    .limit(1000);
  exigir(lidas, "Falha ao ler as buscas de viagens próximas");
  const rotas = new Map(e.monitores.map((m) => [m.id, m]));
  return linhasSchema.parse(lidas.data ?? []).flatMap((l) => {
    const m = rotas.get(l.monitor_id);
    if (!m) return [];
    const { origin, destination } = m;
    const { cents } = lerMarcaPerto(l.fields);
    return [
      {
        origin,
        destination,
        date: l.range_start,
        dia: l.round_date,
        cents,
        falhou: l.error !== null,
      },
    ];
  });
}

/**
 * Quem busca cada data: sempre o mesmo monitor, para duas checagens ao mesmo tempo não
 * gastarem duas buscas (o índice único da tabela recusa a segunda). O de datas escolhidas à
 * mão vem primeiro, porque tem os horários daquela viagem. O que só roda na segunda não conta
 * nos outros dias: a busca ficaria à espera e prenderia a fila; na segunda, fica por último.
 */
function quemBusca(e: Entrada, ativos: MonitorDaViagem[]): Map<string, string> {
  const peso = (m: MonitorDaViagem) =>
    (m.frequency === "weekly" ? 2 : 0) + (m.rule.kind === "dates" ? 0 : 1);
  const dono = new Map<string, string>();
  const rodamHoje = ativos.filter((m) => m.frequency !== "weekly" || weekday(e.today) === 1);
  const emOrdem = rodamHoje.sort(
    (a, b) =>
      peso(a) - peso(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
  for (const m of emOrdem)
    for (const { date } of expandRule(m.rule, {
      today: e.today,
      // O feriadão fica no próprio horizonte do monitor, como nas datas distantes.
      horizonWeeks: m.rule.kind === "holiday" ? m.horizon_weeks : SEMANAS,
      holidays: e.holidays,
    })) {
      const k = chaveDaData(m, date);
      if (!dono.has(k)) dono.set(k, m.id);
    }
  return dono;
}

/**
 * Escolhe a viagem de hoje e deixa as datas à espera. Devolve quantas datas ficaram. Falha
 * aqui não tira as buscas das datas distantes: vai para o registro.
 */
export async function escolherViagemDoDia(e: Entrada): Promise<number> {
  try {
    const ativos = e.monitores.filter((m) => m.active);
    const [viagens, vistas] = await Promise.all([viagensDaPessoa(e, ativos), vistasAntes(e)]);
    const dono = quemBusca(e, ativos);
    const possiveis = comAlvo(naFaixaProxima(viagens, e.today), new Set(dono.keys()));
    const viagem = escolherViagem(possiveis, vistas, e.today);
    if (!viagem) return 0;
    const linhas = viagem.datas.flatMap((date) => {
      const monitor_id = dono.get(chaveDaData(viagem, date));
      if (!monitor_id) return [];
      return [
        {
          user_id: e.userId,
          monitor_id,
          round_date: e.today,
          checked_at: e.now,
          range_start: date,
          range_end: date,
          requests: 0,
          error: A_ESPERA,
          fields: marcaPerto(null),
        },
      ];
    });
    exigir(
      await e.client.from(TABELA_DO_GOOGLE).upsert(linhas, {
        onConflict: "monitor_id,round_date,range_start",
        ignoreDuplicates: true,
      }),
      "Falha ao reservar a viagem do dia",
    );
    return linhas.length;
  } catch (erro) {
    await registrarFalha("precos:viagem-do-dia", erro);
    return 0;
  }
}
