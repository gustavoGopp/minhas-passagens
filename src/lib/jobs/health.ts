/** Saúde do agendador e retenção de dados (lógica pura, testada). */
import { z } from "zod";
import { DEFAULT_TZ } from "@/lib/trips/draft";

/** Último tick mais velho que isto = agendador parado. */
export const STALE_TICK_MINUTES = 30;
/** No máximo um e-mail de alerta por este intervalo. */
export const ALERT_EVERY_HOURS = 20;
/** Tick de reconciliação disparado pelo vigia, no máximo uma vez por este intervalo. */
export const RECONCILE_EVERY_MINUTES = 60;

export const RETENTION_DAYS = { price_observations: 180, price_checks: 365 } as const;

/** Minutos desde o último tick (null se nunca houve). */
export function minutesSince(iso: string | null | undefined, nowIso: string): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.parse(nowIso) - t) / 60_000);
}

/** Agendador parado: nunca rodou ou o último tick passou do limite. */
export function isTickStale(
  lastTick: string | null | undefined,
  nowIso: string,
  maxMinutes = STALE_TICK_MINUTES,
): boolean {
  const m = minutesSince(lastTick, nowIso);
  return m == null || m > maxMinutes;
}

/** Já passou o intervalo desde a última vez (ou nunca aconteceu). */
export function intervalElapsed(
  last: string | null | undefined,
  nowIso: string,
  minutes: number,
): boolean {
  const m = minutesSince(last, nowIso);
  return m == null || m >= minutes;
}

/** A tarefa diária ainda não rodou hoje (datas YYYY-MM-DD, UTC). */
export function dailyDue(lastRunDate: string | null | undefined, nowIso: string): boolean {
  return lastRunDate !== nowIso.slice(0, 10);
}

/** Instantes de corte: apaga o que for mais antigo que isto. */
export function retentionCutoffs(nowIso: string) {
  const now = Date.parse(nowIso);
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  return {
    price_observations: ago(RETENTION_DAYS.price_observations),
    price_checks: ago(RETENTION_DAYS.price_checks),
  };
}

/** Texto do e-mail de alerta (sem dados pessoais além do horário). */
export function staleTickEmail(lastTick: string | null, nowIso: string, appUrl: string) {
  const m = minutesSince(lastTick, nowIso);
  const quando =
    m == null
      ? "O agendador nunca registrou um ciclo."
      : m < 120
        ? `O último ciclo foi há ${m} minutos.`
        : `O último ciclo foi há ${Math.round(m / 60)} horas.`;
  return {
    subject: "Minhas Passagens: agendador parado",
    text: [
      quando,
      "Sem ele, não há avisos de check-in, preço ou feriado.",
      "",
      "O que fazer:",
      "1. Veja se o projeto do Supabase está pausado (supabase.com/dashboard) e restaure.",
      "2. No GitHub, rode o workflow “Supabase — notificações e agendador” para reagendar o pg_cron.",
      "",
      "Um ciclo de reconciliação já foi rodado agora pelo vigia diário da Vercel.",
      appUrl ? `${appUrl}/app/notificacoes` : "",
    ]
      .filter((l, i, a) => l || a[i - 1])
      .join("\n"),
  };
}

/** Texto do e-mail quando o banco não responde ao vigia (sem dado pessoal). */
export function bancoForaEmail() {
  return {
    subject: "Minhas Passagens: o banco não responde",
    text: [
      "O vigia diário não conseguiu falar com o banco de dados. Enquanto isso, o app não abre e nenhum aviso sai.",
      "",
      "O que fazer:",
      "1. Abra o app. Se ele abrir normal, foi passageiro.",
      "2. Se não abrir, entre em https://supabase.com/dashboard e veja se o projeto está pausado. Se estiver, clique em “Restore project”.",
      "3. Se não estiver pausado, abra uma sessão do Claude Code e cole este e-mail.",
    ].join("\n"),
  };
}

/** Backup semanal: sem cópia nova por mais do que isto, o dono é avisado. */
export const BACKUP_MAX_DAYS = 8;
export const BACKUP_ARTIFACT = "supabase-backup";

/**
 * Data da cópia de backup mais recente que ainda existe, lida da resposta de
 * GET /repos/{dono}/{repo}/actions/artifacts?name=supabase-backup do GitHub.
 * Null quando não há cópia ou a resposta não tem a lista (erro, limite de uso).
 */
export function latestBackupAt(response: unknown): string | null {
  const list = (response as { artifacts?: unknown } | null)?.artifacts;
  if (!Array.isArray(list)) return null;
  let latest: number | null = null;
  for (const item of list as { name?: unknown; expired?: unknown; created_at?: unknown }[]) {
    if (item?.name !== BACKUP_ARTIFACT || item.expired === true) continue;
    const t = Date.parse(String(item.created_at));
    if (!Number.isNaN(t) && (latest == null || t > latest)) latest = t;
  }
  return latest == null ? null : new Date(latest).toISOString();
}

export type BackupCheck =
  | { status: "desconhecido" }
  | { status: "em dia"; last: string }
  | { status: "atrasado"; last: string | null };

/**
 * Lê a resposta do GitHub. Sem a lista de cópias (limite de uso, erro,
 * repositório privado) o resultado é "desconhecido": não dá para afirmar que
 * não existe cópia, então isso nunca gera o alerta de backup atrasado.
 */
export function backupCheck(response: unknown, nowIso: string): BackupCheck {
  if (!Array.isArray((response as { artifacts?: unknown } | null)?.artifacts)) {
    return { status: "desconhecido" };
  }
  const last = latestBackupAt(response);
  if (last && !isBackupStale(last, nowIso)) return { status: "em dia", last };
  return { status: "atrasado", last };
}

/** Dias seguidos sem conseguir conferir o backup antes de avisar o dono. */
export const BACKUP_UNKNOWN_DAYS = 3;

/** Faz mais de BACKUP_UNKNOWN_DAYS que a conferência não dá certo (null = começa a contar agora). */
export function backupCheckOverdue(
  lastChecked: string | null | undefined,
  nowIso: string,
): boolean {
  const m = minutesSince(lastChecked, nowIso);
  return m != null && m > BACKUP_UNKNOWN_DAYS * 24 * 60;
}

/** Texto do e-mail quando o vigia não consegue conferir o backup há dias. */
export function unknownBackupEmail(repo: string) {
  return {
    subject: "Minhas Passagens: não consegui conferir o backup",
    text: [
      `Há mais de ${BACKUP_UNKNOWN_DAYS} dias não consegui conferir no GitHub se o backup semanal está sendo feito.`,
      "Pode ser só uma falha de acesso, mas vale olhar:",
      `https://github.com/${repo}/actions/workflows/supabase-backup.yml`,
    ].join("\n"),
  };
}

/** Backup atrasado: nenhuma cópia, ou a mais recente passou do limite de dias. */
export function isBackupStale(
  lastBackup: string | null | undefined,
  nowIso: string,
  maxDays = BACKUP_MAX_DAYS,
): boolean {
  const m = minutesSince(lastBackup, nowIso);
  return m == null || m > maxDays * 24 * 60;
}

/** Texto do e-mail de backup atrasado (sem dados pessoais). */
export function staleBackupEmail(lastBackup: string | null, nowIso: string, repo: string) {
  const m = minutesSince(lastBackup, nowIso);
  const quando =
    m == null
      ? "Não há nenhuma cópia de backup guardada no GitHub."
      : `A última cópia de backup foi feita há ${Math.floor(m / 1440)} dias.`;
  return {
    subject: "Minhas Passagens: backup atrasado",
    text: [
      quando,
      "O backup deveria rodar todo domingo. As cópias duram 28 dias; sem cópia nova, depois disso não sobra nenhuma.",
      "",
      "O que fazer:",
      `1. Abra https://github.com/${repo}/actions/workflows/supabase-backup.yml`,
      "2. Se houver um aviso de que o workflow foi desligado por inatividade (60 dias sem commits), clique em “Enable workflow”.",
      "3. Clique em “Run workflow” para fazer um backup agora.",
    ].join("\n"),
  };
}

/**
 * Lista de GET /repos/{dono}/{repo}/actions/workflows/supabase-backup.yml/runs
 * (API pública do GitHub), conferida na entrada. Campos não usados passam sem olhar.
 */
const execucoesSchema = z.looseObject({
  workflow_runs: z.array(
    z.looseObject({
      status: z.string().nullish(),
      conclusion: z.string().nullish(),
      created_at: z.string(),
      html_url: z.string().nullish(),
    }),
  ),
});

/** Resultados que não dizem nada sobre o backup: a execução não conta. */
const NAO_CONTA = new Set(["skipped", "neutral"]);

export type ExecucaoDoBackup =
  | { status: "desconhecido" }
  | { status: "ok"; em: string }
  | { status: "falhou"; em: string; resultado: string; link: string | null };

/**
 * Resultado da última execução terminada do workflow de backup (backup semanal e
 * ensaio mensal de restauração), M1. Sem a lista (limite de uso, erro) ou sem
 * execução terminada: "desconhecido", que nunca gera alerta.
 */
export function ultimaExecucaoDoBackup(response: unknown): ExecucaoDoBackup {
  const lido = execucoesSchema.safeParse(response);
  if (!lido.success) return { status: "desconhecido" };
  const terminadas = lido.data.workflow_runs
    .filter((r) => r.status === "completed" && r.conclusion && !NAO_CONTA.has(r.conclusion))
    .filter((r) => !Number.isNaN(Date.parse(r.created_at)))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const ultima = terminadas[0];
  if (!ultima?.conclusion) return { status: "desconhecido" };
  if (ultima.conclusion === "success") return { status: "ok", em: ultima.created_at };
  const link = ultima.html_url?.startsWith("https://github.com/") ? ultima.html_url : null;
  return { status: "falhou", em: ultima.created_at, resultado: ultima.conclusion, link };
}

/** Texto do e-mail quando a última execução do backup não deu certo (sem dado pessoal). */
export function backupFalhouEmail(
  falha: { em: string; resultado: string; link: string | null },
  repo: string,
) {
  const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: DEFAULT_TZ }).format(new Date(falha.em));
  return {
    subject: "Minhas Passagens: o backup falhou",
    text: [
      `A última execução do backup (ou do ensaio de restauração), de ${dia}, terminou com "${falha.resultado}".`,
      "Enquanto não houver uma execução que dê certo, não dá para confiar que o backup volta.",
      "",
      "O que fazer:",
      `1. Abra ${falha.link ?? `https://github.com/${repo}/actions/workflows/supabase-backup.yml`} e veja o passo em vermelho.`,
      "2. Abra uma sessão do Claude Code e cole este e-mail.",
    ].join("\n"),
  };
}
