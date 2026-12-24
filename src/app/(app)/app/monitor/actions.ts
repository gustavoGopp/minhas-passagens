"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { getDecryptedKey } from "@/lib/integrations/repo";
import { runPilot, type PilotReport } from "@/lib/prices/pilot";
import { ProviderAuthError } from "@/lib/prices/providers/types";
import { verificarAgora } from "@/lib/prices/verificar-agora";
import { deleteMonitor, getMonitor, saveMonitor, setMonitorActive } from "@/lib/prices/repo";
import { loadHolidayContext } from "@/lib/holidays/context";
import { planoDosFeriadoes } from "@/lib/prices/feriadoes";
import { listMonitors } from "@/lib/prices/repo";
import { horizonFor, longWeekendPlan, PONTE_AEREA } from "@/lib/prices/rule";
import { monitorInputSchema, type MonitorInput } from "@/lib/prices/schema";
import { ganhouDatasNovas } from "@/lib/prices/vencidos";
import { getProfile } from "@/lib/profiles/repo";
import { parseMoney } from "@/lib/trips/money";
import { utcToLocal } from "@/lib/trips/time";
import { CHAVE_RECUSADA, erroDaChecagem } from "./erro-da-checagem";
import { temPonteAerea } from "./ponte-aerea";

export interface MonitorFormState {
  ok?: boolean;
  error?: string;
  message?: string;
}

function refresh(id?: string) {
  revalidatePath("/app/monitor");
  if (id) revalidatePath(`/app/monitor/${id}`);
}

/** O formulário envia o monitor como JSON num campo oculto (regra com várias janelas). */
export async function saveMonitorAction(
  _prev: MonitorFormState,
  fd: FormData,
): Promise<MonitorFormState> {
  const user = await getCurrentUser();
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("payload") ?? "{}"));
  } catch {
    return { error: "Dados inválidos" };
  }
  // Os valores vêm também como texto digitado: o servidor relê e recusa o que
  // não for um valor em reais, em vez de confiar na conta feita no navegador.
  if (raw && typeof raw === "object") {
    const target = parseMoney(String(fd.get("target_text") ?? ""));
    if (!target.ok) return { error: `Preço-alvo: ${target.message}` };
    (raw as Record<string, unknown>).target_cents = target.cents ?? 0;
    if (fd.get("margin_mode") === "brl") {
      const margin = parseMoney(String(fd.get("margin_text") ?? ""));
      if (!margin.ok) return { error: `Margem: ${margin.message}` };
      (raw as Record<string, unknown>).margin_cents = margin.cents;
    }
  }
  const parsed = monitorInputSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const id = z
    .uuid()
    .or(z.literal(""))
    .parse(fd.get("id") ?? "");
  const profile = await getProfile(user.id);
  const tz = profile?.timezone ?? "America/Sao_Paulo";
  const antes = id ? await getMonitor(user.id, id) : null;
  const hoje = utcToLocal(new Date().toISOString(), tz).slice(0, 10);
  const religa = Boolean(antes && ganhouDatasNovas(antes.rule, parsed.data.rule, hoje));
  const savedId = await saveMonitor(
    user.id,
    religa ? { ...parsed.data, active: true } : parsed.data,
    tz,
    id || undefined,
    // Com outras datas, não é mais o monitor daquele feriadão, que a limpeza pausaria.
    religa ? { long_weekend: null } : {},
  );
  refresh(savedId);
  redirect(`/app/monitor/${savedId}?salvo=1`);
}

/** Atalho: cria os dois monitores da ponte aérea semanal com as janelas da entrevista. */
export async function createPonteAereaAction(
  _prev: MonitorFormState,
  fd: FormData,
): Promise<MonitorFormState> {
  const user = await getCurrentUser();
  // M4: com os dois sentidos já criados (outra aba, toque duplo), não cria dois iguais.
  if (temPonteAerea(await listMonitors(user.id)))
    return { error: "Você já monitora a ponte aérea nos dois sentidos." };
  const targetInput = parseMoney(String(fd.get("target") ?? ""));
  if (!targetInput.ok) return { error: `Preço-alvo: ${targetInput.message}` };
  const target = targetInput.cents;
  if (!target) return { error: "Informe o preço-alvo por trecho." };
  const marginInput = parseMoney(String(fd.get("margin") ?? ""));
  if (!marginInput.ok) return { error: `Margem: ${marginInput.message}` };
  const margin = marginInput.cents ?? 0;
  const profile = await getProfile(user.id);
  const tz = profile?.timezone ?? "America/Sao_Paulo";
  const base: Omit<MonitorInput, "name" | "origin" | "destination" | "rule"> = {
    kind: "weekly",
    horizon_weeks: 8,
    target_cents: target,
    margin_cents: margin,
    margin_pct: null,
    airlines: ["AD", "G3", "LA"],
    allow_connections: false,
    max_duration_min: null,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
  };
  for (const [name, leg] of [
    ["Ponte aérea RJ → SP", PONTE_AEREA.rioSp],
    ["Ponte aérea SP → RJ", PONTE_AEREA.spRio],
  ] as const) {
    await saveMonitor(
      user.id,
      monitorInputSchema.parse({
        ...base,
        name,
        origin: leg.origin,
        destination: leg.destination,
        rule: leg.rule,
      }),
      tz,
    );
  }
  refresh();
  return {
    ok: true,
    message: "Dois monitores criados. A primeira checagem roda em até 5 minutos.",
  };
}

/** "Verificar agora": no máximo uma vez a cada 10 minutos por monitor. */
export async function checkNowAction(
  _prev: MonitorFormState,
  fd: FormData,
): Promise<MonitorFormState> {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  const monitor = await getMonitor(user.id, id);
  if (!monitor) return { error: "Monitor não encontrado." };
  if (monitor.last_checked_at && Date.now() - Date.parse(monitor.last_checked_at) < 10 * 60_000) {
    return { error: "Verificado há menos de 10 minutos. Tente daqui a pouco." };
  }
  const r = await verificarAgora(user.id, monitor);
  refresh(id);
  if (!r.ok) return { error: erroDaChecagem(r.error) ?? undefined };
  const s = r.result.summary;
  return {
    ok: true,
    message: `${s.dates_matched} de ${s.target_dates} datas com preço nas suas janelas${
      r.result.alerts.length ? ` · ${r.result.alerts.length} aviso(s) na fila` : ""
    }.`,
  };
}

export async function deleteMonitorAction(fd: FormData) {
  const user = await getCurrentUser();
  await deleteMonitor(user.id, z.uuid().parse(fd.get("id")));
  refresh();
  redirect("/app/monitor");
}

export async function toggleMonitorAction(fd: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().parse(fd.get("id"));
  await setMonitorActive(user.id, id, fd.get("active") === "true");
  refresh(id);
}

export interface PilotState {
  report?: PilotReport;
  error?: string;
}

/** Piloto: cobertura do Travelpayouts em SDU↔CGH nas próximas semanas (só leitura). */
export async function runPilotAction(_prev: PilotState, fd: FormData): Promise<PilotState> {
  const user = await getCurrentUser();
  const key = await getDecryptedKey(user.id, "travelpayouts");
  if (!key) return { error: "Cadastre o token do Travelpayouts em Mais → Integrações." };
  const weeks = z.coerce.number().int().min(1).max(12).catch(8).parse(fd.get("weeks"));
  const today = new Date().toISOString().slice(0, 10);
  try {
    return { report: await runPilot({ token: key, today, weeks }) };
  } catch (e) {
    if (e instanceof ProviderAuthError) return { error: CHAVE_RECUSADA };
    await registrarFalha("tela:piloto", e);
    return { error: "A fonte de preços não respondeu. Tente de novo em alguns minutos." };
  }
}

/**
 * "Monitorar este feriadão": cria os monitores de ida e volta do feriadão com as
 * janelas da ponte aérea. Copia alvo, companhias e provedor do monitor semanal
 * da mesma rota, se houver; senão usa R$ 250 ± R$ 50. Não duplica.
 */
export async function monitorLongWeekendAction(fd: FormData) {
  const user = await getCurrentUser();
  const start = z.iso.date().parse(fd.get("start"));
  const ctx = await loadHolidayContext(user.id, 52);
  const item = ctx.longWeekends.find((x) => x.lw.start === start);
  if (!item || item.monitors.length) {
    refreshHolidayViews();
    return;
  }
  const existing = await listMonitors(user.id);
  const tz = ctx.profile?.timezone ?? "America/Sao_Paulo";
  for (const leg of longWeekendPlan(item.lw)) {
    const model = existing.find(
      (m) => m.kind === "weekly" && m.origin === leg.origin && m.destination === leg.destination,
    );
    const input = monitorInputSchema.parse({
      name: leg.name,
      kind: "dates",
      origin: leg.origin,
      destination: leg.destination,
      rule: leg.rule,
      horizon_weeks: horizonFor(item.lw, ctx.today),
      target_cents: model?.target_cents ?? 25000,
      margin_cents: model ? model.margin_cents : 5000,
      margin_pct: model?.margin_pct ?? null,
      airlines: model?.airlines ?? ["AD", "G3", "LA"],
      allow_connections: model?.allow_connections ?? false,
      max_duration_min: model?.max_duration_min ?? null,
      frequency: "daily",
      provider: model?.provider ?? "travelpayouts",
      active: true,
    });
    await saveMonitor(user.id, input, tz, undefined, { long_weekend: start });
  }
  refreshHolidayViews();
}

function refreshHolidayViews() {
  revalidatePath("/app");
  revalidatePath("/app/calendario");
  revalidatePath("/app/monitor");
}

/**
 * "Monitorar todos" os feriadões (C17): cria os monitores de ida e volta de todos os
 * feriadões das próximas 52 semanas, sem gerar custo (planoDosFeriadoes confere a
 * cota). Não duplica: com monitor de feriadão já criado, só volta para Preços.
 */
export async function monitorarTodosAction() {
  const user = await getCurrentUser();
  const ctx = await loadHolidayContext(user.id, 52);
  const existentes = await listMonitors(user.id);
  if (existentes.some((m) => m.kind === "holiday")) redirect("/app/monitor");
  const plano = planoDosFeriadoes({
    monitors: existentes,
    holidays: ctx.holidays,
    today: ctx.today,
  });
  const tz = ctx.profile?.timezone ?? "America/Sao_Paulo";
  const ids: string[] = [];
  for (const m of plano.monitores)
    ids.push(await saveMonitor(user.id, monitorInputSchema.parse(m), tz));
  refreshHolidayViews();
  redirect(`/app/monitor?feriadoes=${ids.join(",")}`);
}

/** "Desfazer" logo depois de "Monitorar todos": apaga só os monitores de feriadão da lista. */
export async function desfazerFeriadoesAction(fd: FormData) {
  const user = await getCurrentUser();
  const ids = z
    .array(z.uuid())
    .max(2)
    .parse(String(fd.get("ids") ?? "").split(","));
  for (const id of ids) {
    const m = await getMonitor(user.id, id);
    if (m?.kind === "holiday") await deleteMonitor(user.id, id);
  }
  refreshHolidayViews();
  redirect("/app/monitor");
}
