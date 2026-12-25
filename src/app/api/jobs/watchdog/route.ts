import { NextResponse, type NextRequest } from "next/server";
import {
  ALERT_EVERY_HOURS,
  BACKUP_ARTIFACT,
  backupCheck,
  backupCheckOverdue,
  backupFalhouEmail,
  bancoForaEmail,
  ultimaExecucaoDoBackup,
  isTickStale,
  minutesSince,
  RECONCILE_EVERY_MINUTES,
  staleBackupEmail,
  staleTickEmail,
  unknownBackupEmail,
} from "@/lib/jobs/health";
import { comPrazo } from "@/lib/jobs/prazo";
import { runTick } from "@/lib/jobs/tick";
import { falhasDesde, registrarFalha } from "@/lib/falhas";
import { resumoDasFalhas } from "@/lib/falhas-resumo";
import { getDecryptedKeyWith } from "@/lib/integrations/repo";
import { sendEmailDetailed } from "@/lib/notify/email";
import { claimInterval, getConfig, safeEqual, setConfig } from "@/lib/notify/config";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { envOpcional } from "@/lib/env";
import { donoConfigurado, semCuringas } from "@/lib/dono";

export const maxDuration = 60;

/**
 * Vigia diário (Vercel Cron, independente do pg_cron). Se o último tick tiver
 * mais de 30 minutos: roda um tick de reconciliação (no máximo 1 por hora) e
 * manda e-mail ao dono da instância com a chave Resend dele (no máximo 1 a cada 20 h).
 * Se o banco não responder, avisa só com o que está nas variáveis da Vercel.
 * Também confere a data do último backup no GitHub e avisa se passar de 8 dias,
 * e manda o resumo das falhas do servidor das últimas 24 horas, se houver (P23).
 * Exige CRON_SECRET na Vercel (o cron envia "Authorization: Bearer <CRON_SECRET>"):
 * sem ele, ninguém de fora consegue disparar ticks pelo vigia.
 */
export async function GET(request: NextRequest) {
  const secret = envOpcional().CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Defina CRON_SECRET nas variáveis da Vercel para ligar o vigia." },
      { status: 503 },
    );
  }
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }

  try {
    return await vigiar();
  } catch (e) {
    // Quem lança aqui é o banco, na primeira leitura ou no meio do caminho.
    return NextResponse.json(
      { ok: false, banco: "fora", emailed: await avisarBancoFora(e) },
      { status: 503 },
    );
  }
}

async function vigiar() {
  const now = new Date().toISOString();
  const cfg = await comPrazo(getConfig(["last_tick_at", "app_url"]));
  const appUrl = (cfg.app_url ?? envOpcional().NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const minutes = minutesSince(cfg.last_tick_at, now);
  if (!isTickStale(cfg.last_tick_at, now)) {
    const backup = await checkBackup(now);
    const falhas = await checkFalhas(now, appUrl);
    return NextResponse.json({ ok: true, stale: false, minutes, backup, falhas });
  }

  let reconciled = false;
  // Reserva atômica: chamadas simultâneas não rodam ticks em paralelo.
  if ((await claimInterval("watchdog_run_at", now, RECONCILE_EVERY_MINUTES)).claimed) {
    try {
      await runTick({ now, recordTick: false });
      reconciled = true;
    } catch (e) {
      // segue para o alerta
      await registrarFalha("vigia:reconciliacao", e);
    }
  }

  const emailed = await alertOwner(
    "watchdog_alert_at",
    now,
    staleTickEmail(cfg.last_tick_at ?? null, now, appUrl),
  );

  // O backup é conferido por último: nada aqui pode atrasar ou derrubar o
  // ciclo de reconciliação e o alerta de agendador parado.
  const backup = await checkBackup(now);
  const falhas = await checkFalhas(now, appUrl);
  return NextResponse.json({ ok: true, stale: true, minutes, reconciled, emailed, backup, falhas });
}

/**
 * O banco não respondeu: o e-mail e a chave do dono, que moram nele, não estão ao alcance.
 * Sobram DONO_EMAIL e RESEND_API_KEY, das variáveis da Vercel; sem elas, ninguém é avisado
 * por aqui. O vigia roda uma vez por dia, então não há o que repetir.
 */
async function avisarBancoFora(erro: unknown): Promise<boolean> {
  // Só no registro da Vercel: gravar a falha pediria o banco que não respondeu.
  console.error("[falha] vigia:banco", erro);
  const env = envOpcional();
  const dono = donoConfigurado(env.DONO_EMAIL);
  if (dono.tipo !== "email" || !env.RESEND_API_KEY) return false;
  const mail = bancoForaEmail();
  return (await sendEmailDetailed(dono.email, mail.subject, mail.text, null)).ok;
}

/**
 * Resumo das falhas das últimas 24 horas no e-mail do dono (decisão de 27/11).
 * Sem falha, nada sai. Nunca lança: o resumo não derruba o resto do vigia.
 */
async function checkFalhas(now: string, appUrl: string) {
  try {
    const desde = new Date(Date.parse(now) - 24 * 3_600_000).toISOString();
    const linhas = await falhasDesde(desde);
    const mail = resumoDasFalhas(linhas, now, appUrl);
    if (!mail) return { total: 0 };
    return { total: linhas.length, emailed: await alertOwner("falhas_alert_at", now, mail) };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Conta do dono da instância (src/lib/dono.ts): a de DONO_EMAIL ou, sem a variável,
 * a mais antiga. Variável errada (não é e-mail ou não acha conta) devolve null e vai
 * para o registro de falhas: o alerta não sai para outra pessoa.
 */
async function contaDoDono(
  admin: ReturnType<typeof createSupabaseAdminClient>,
): Promise<{ id: string; email: string | null } | null> {
  const cfg = donoConfigurado(envOpcional().DONO_EMAIL);
  if (cfg.tipo === "invalido") {
    await registrarFalha("vigia:dono", "DONO_EMAIL não é um e-mail válido");
    return null;
  }
  const consulta = admin.from("profiles").select("id, email");
  const { data, error } = await (cfg.tipo === "email"
    ? consulta.ilike("email", semCuringas(cfg.email)).limit(2)
    : consulta.order("created_at").limit(1));
  if (error) {
    await registrarFalha("vigia:dono", error);
    return null;
  }
  if (cfg.tipo === "email" && data.length !== 1) {
    await registrarFalha(
      "vigia:dono",
      data.length
        ? "DONO_EMAIL corresponde a mais de uma conta"
        : "DONO_EMAIL não corresponde a nenhuma conta",
    );
    return null;
  }
  return data[0] ?? null;
}

/**
 * E-mail ao dono da instância (contaDoDono), no máximo um por tipo de alerta a cada
 * ALERT_EVERY_HOURS.
 */
async function alertOwner(
  claimKey: "watchdog_alert_at" | "backup_alert_at" | "backup_falha_alert_at" | "falhas_alert_at",
  now: string,
  mail: { subject: string; text: string },
): Promise<boolean> {
  const alert = await claimInterval(claimKey, now, ALERT_EVERY_HOURS * 60);
  if (!alert.claimed) return false;
  let emailed = false;
  const admin = createSupabaseAdminClient();
  const owner = await contaDoDono(admin);
  if (owner && !owner.email) await registrarFalha("vigia:dono", "conta do dono sem e-mail");
  if (owner?.email) {
    const key = await getDecryptedKeyWith(admin, owner.id as string, "resend").catch(() => null);
    const res = await sendEmailDetailed(owner.email as string, mail.subject, mail.text, key);
    emailed = res.ok;
    // Só o código do motivo: o texto do Resend pode trazer o e-mail do dono.
    if (!res.ok)
      await registrarFalha("vigia:envio", `Alerta ${claimKey} não enviado: ${res.reason}`);
  }
  // Sem e-mail enviado, libera a reserva para tentar no próximo dia de vigia.
  if (!emailed) await setConfig({ [claimKey]: alert.previous ?? "1970-01-01T00:00:00.000Z" });
  return emailed;
}

/** Repositório do backup: BACKUP_GITHUB_REPO ("dono/repo") ou as variáveis de sistema da Vercel. */
function repoDoBackup(): string | null {
  const env = envOpcional();
  const owner = env.VERCEL_GIT_REPO_OWNER;
  const slug = env.VERCEL_GIT_REPO_SLUG;
  const repo = env.BACKUP_GITHUB_REPO || (owner && slug ? `${owner}/${slug}` : "");
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : null;
}

/** Data da última cópia e resultado da última execução do backup (M1). */
async function checkBackup(now: string) {
  const copia = await checkCopiaDoBackup(now);
  const execucao = await checkExecucaoDoBackup(now);
  return { ...copia, execucao };
}

/**
 * Resultado da última execução terminada do workflow de backup (backup semanal e
 * ensaio mensal), pela API pública do GitHub, sem credencial. Falha, cancelamento
 * ou tempo esgotado: avisa o dono. Nunca lança.
 */
async function checkExecucaoDoBackup(now: string) {
  try {
    const repo = repoDoBackup();
    if (!repo) return { status: "sem repositório" as const };
    let body: unknown = null;
    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/supabase-backup.yml/runs?per_page=10`,
        { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) body = await res.json();
    } catch {
      // rede ou tempo esgotado: fica como "desconhecido"
    }
    const execucao = ultimaExecucaoDoBackup(body);
    if (execucao.status !== "falhou") return execucao;
    const emailed = await alertOwner(
      "backup_falha_alert_at",
      now,
      backupFalhouEmail(execucao, repo),
    );
    return { ...execucao, emailed };
  } catch {
    return { status: "erro" as const };
  }
}

/**
 * Confere no GitHub (API pública, sem credencial) quando foi feita a última
 * cópia de backup. Nunca lança: qualquer falha vira um status.
 * Sem conseguir conferir por alguns dias seguidos, avisa o dono.
 */
async function checkCopiaDoBackup(now: string) {
  try {
    const repo = repoDoBackup();
    if (!repo) return { status: "sem repositório" as const };
    let body: unknown = null;
    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/actions/artifacts?name=${BACKUP_ARTIFACT}&per_page=20`,
        { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) body = await res.json();
    } catch {
      // rede ou tempo esgotado: fica como "desconhecido"
    }
    const result = backupCheck(body, now);
    if (result.status === "desconhecido") {
      const { backup_checked_at: lastChecked } = await getConfig(["backup_checked_at"]);
      if (!lastChecked) await setConfig({ backup_checked_at: now });
      else if (backupCheckOverdue(lastChecked, now)) {
        return {
          ...result,
          emailed: await alertOwner("backup_alert_at", now, unknownBackupEmail(repo)),
        };
      }
      return result;
    }
    await setConfig({ backup_checked_at: now });
    if (result.status === "em dia") return result;
    const emailed = await alertOwner(
      "backup_alert_at",
      now,
      staleBackupEmail(result.last, now, repo),
    );
    return { ...result, emailed };
  } catch {
    return { status: "erro" as const };
  }
}
