import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { addDays } from "@/lib/holidays/dates";
import type { NotifyEvent } from "@/lib/notify/events";
import { nearThreshold } from "@/lib/prices/alerts";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { avisosDeFaltaPerto, estaNaHora } from "./falta-perto";
import { aindaNaoSairam, dadosDaRotina, perfisDaRotina, type PerfilDaRotina } from "./repo";
import { precosVistos } from "./precos";
import { proximasSemanas } from "./semanas";
import { achadosDaPessoa } from "./tudo-certo-repo";

/** A semana de hoje, a seguinte e uma de folga, para a volta comprada de última hora. */
const SEMANAS = 3;

async function daPessoa(
  admin: SupabaseClient,
  p: PerfilDaRotina,
  now: string,
): Promise<NotifyEvent[]> {
  if (!estaNaHora(now, p.timezone || DEFAULT_TZ)) return [];
  const dados = await dadosDaRotina(admin, p, now);
  const { rotina, monitores, timeZone } = dados;
  if (!rotina) return [];
  const doId = new Map(monitores.map((m) => [m.id, m]));
  const montar = (precos: Parameters<typeof proximasSemanas>[0]["precos"]) =>
    proximasSemanas({ ...dados, rotina, precos, now, quantas: SEMANAS });
  const avisos = (
    semanas: ReturnType<typeof montar>,
    achados: Awaited<ReturnType<typeof achadosDaPessoa>>,
  ) =>
    avisosDeFaltaPerto({
      semanas,
      achados,
      tetoDe: (id) => {
        const m = doId.get(id);
        return m ? nearThreshold(m) : null;
      },
      now,
      timeZone,
    });
  // O agendador roda a cada 5 minutos: preço e e-mail só quando há aviso por sair.
  const chaves = avisos(montar([]), []).map((a) => a.key);
  if (!chaves.length) return [];
  const faltam = await aindaNaoSairam(admin, p.id, chaves);
  if (!faltam.size) return [];
  const achados = await achadosDaPessoa(admin, p.id, await listTrips(p.id, admin));
  // A passagem que já está no Gmail, à espera da confirmação, dispensa os preços.
  if (!avisos(montar([]), achados).some((a) => faltam.has(a.key))) return [];
  const ate = addDays(now.slice(0, 10), SEMANAS * 7);
  const precos = await precosVistos(admin, p.id, rotina, now, ate, { paraComprar: true });
  return avisos(montar(precos), achados).filter((a) => faltam.has(a.key));
}

/** Os trechos da rotina a até 7 dias e sem passagem, por pessoa. */
export async function avisosDaFalta(
  admin: SupabaseClient,
  now: string,
): Promise<Map<string, NotifyEvent[]>> {
  const avisos = new Map<string, NotifyEvent[]>();
  for (const p of await perfisDaRotina(admin)) {
    try {
      const dela = await daPessoa(admin, p, now);
      if (dela.length) avisos.set(p.id, dela);
    } catch (e) {
      await registrarFalha("agendador:falta-perto", e);
    }
  }
  return avisos;
}
