import { describe, expect, it } from "vitest";
import {
  backupCheck,
  backupCheckOverdue,
  dailyDue,
  intervalElapsed,
  isBackupStale,
  isTickStale,
  latestBackupAt,
  minutesSince,
  retentionCutoffs,
  staleBackupEmail,
  staleTickEmail,
  unknownBackupEmail,
  backupFalhouEmail,
  ultimaExecucaoDoBackup,
} from "./health";

const now = "2026-11-03T12:00:00.000Z";

describe("saúde do agendador", () => {
  it("considera parado sem tick ou com tick há mais de 30 min", () => {
    expect(isTickStale(null, now)).toBe(true);
    expect(isTickStale("lixo", now)).toBe(true);
    expect(isTickStale("2026-11-03T11:35:00Z", now)).toBe(false);
    expect(isTickStale("2026-11-03T11:30:00Z", now)).toBe(false);
    expect(isTickStale("2026-11-03T11:29:00Z", now)).toBe(true);
  });

  it("limita alertas e reconciliações por intervalo", () => {
    expect(intervalElapsed(null, now, 60)).toBe(true);
    expect(intervalElapsed("2026-11-03T11:30:00Z", now, 60)).toBe(false);
    expect(intervalElapsed("2026-11-02T15:00:00Z", now, 20 * 60)).toBe(true);
    expect(minutesSince("2026-11-03T10:00:00Z", now)).toBe(120);
  });

  it("roda a tarefa diária uma vez por dia (UTC)", () => {
    expect(dailyDue(null, now)).toBe(true);
    expect(dailyDue("2026-11-02", now)).toBe(true);
    expect(dailyDue("2026-11-03", now)).toBe(false);
  });

  it("corta observações com mais de 180 dias e checagens com mais de 365", () => {
    expect(retentionCutoffs(now)).toEqual({
      price_observations: "2026-05-07T12:00:00.000Z",
      price_checks: "2025-11-03T12:00:00.000Z",
    });
  });

  it("monta o e-mail de alerta", () => {
    const e = staleTickEmail("2026-11-03T07:00:00Z", now, "https://app.exemplo");
    expect(e.subject).toContain("agendador parado");
    expect(e.text).toContain("há 5 horas");
    expect(e.text).toContain("https://app.exemplo/app/notificacoes");
    expect(staleTickEmail(null, now, "").text).toContain("nunca registrou");
  });
});

// Formato da resposta de GET /repos/{dono}/{repo}/actions/artifacts?name=supabase-backup
// (documentação da API do GitHub), reduzido aos campos usados.
const artefatos = (itens: { created_at: string; expired?: boolean; name?: string }[]) => ({
  total_count: itens.length,
  artifacts: itens.map((i) => ({ name: "supabase-backup", expired: false, ...i })),
});

describe("vigia do backup", () => {
  it("acha a cópia mais recente que ainda existe", () => {
    const resposta = artefatos([
      { created_at: "2026-10-18T06:30:00Z" },
      { created_at: "2026-11-01T06:31:00Z" },
      { created_at: "2026-10-25T06:29:00Z" },
    ]);
    expect(latestBackupAt(resposta)).toBe("2026-11-01T06:31:00.000Z");
  });

  it("ignora cópia expirada, artefato de outro nome e resposta sem lista", () => {
    const resposta = artefatos([
      { created_at: "2026-11-01T06:31:00Z", expired: true },
      { created_at: "2026-11-02T06:31:00Z", name: "playwright-report" },
      { created_at: "2026-10-25T06:29:00Z" },
    ]);
    expect(latestBackupAt(resposta)).toBe("2026-10-25T06:29:00.000Z");
    expect(latestBackupAt(artefatos([]))).toBeNull();
  });

  // Revisão de 26/11: resposta sem a lista (limite de uso, erro) virava
  // "não há nenhuma cópia" e mandaria um alerta falso.
  it("resposta sem a lista de cópias é 'não consegui conferir', não 'sem cópia'", () => {
    expect(backupCheck({ message: "API rate limit exceeded" }, now)).toEqual({
      status: "desconhecido",
    });
    expect(backupCheck(null, now)).toEqual({ status: "desconhecido" });
    expect(backupCheck(artefatos([]), now)).toEqual({ status: "atrasado", last: null });
    expect(backupCheck(artefatos([{ created_at: "2026-11-01T06:31:00Z" }]), now)).toEqual({
      status: "em dia",
      last: "2026-11-01T06:31:00.000Z",
    });
    expect(backupCheck(artefatos([{ created_at: "2026-10-20T06:31:00Z" }]), now).status).toBe(
      "atrasado",
    );
  });

  it("avisa quando passa 3 dias sem conseguir conferir o backup", () => {
    expect(backupCheckOverdue("2026-11-02T12:00:00.000Z", now)).toBe(false); // conferiu ontem
    expect(backupCheckOverdue("2026-10-30T11:00:00.000Z", now)).toBe(true); // há mais de 3 dias
    expect(backupCheckOverdue(null, now)).toBe(false); // nunca conferiu: começa a contar agora
    expect(unknownBackupEmail("dono/repo").text).toContain("não consegui conferir");
  });

  it("considera atrasado sem cópia ou com a última há mais de 8 dias", () => {
    // Hoje simulado: 03/11 ao meio-dia. O backup é semanal (domingo).
    expect(isBackupStale("2026-11-01T06:31:00.000Z", now)).toBe(false); // 2 dias
    expect(isBackupStale("2026-10-26T12:00:00.000Z", now)).toBe(false); // 8 dias exatos
    expect(isBackupStale("2026-10-25T06:29:00.000Z", now)).toBe(true); // 9 dias
    expect(isBackupStale(null, now)).toBe(true);
  });

  it("monta o e-mail de backup atrasado com o que fazer", () => {
    const e = staleBackupEmail("2026-10-20T06:30:00.000Z", now, "dono/repo");
    expect(e.subject).toContain("backup atrasado");
    expect(e.text).toContain("há 14 dias");
    expect(e.text).toContain("https://github.com/dono/repo/actions/workflows/supabase-backup.yml");
    expect(staleBackupEmail(null, now, "dono/repo").text).toContain("Não há nenhuma cópia");
  });
});

// PR 5 do plano de 02/12 (M1): o ensaio de restauração de 02/12 falhou e ninguém
// soube. O vigia confere o resultado da última execução do workflow de backup
// (backup semanal e ensaio mensal), não só a data da cópia.
describe("resultado da última execução do backup", () => {
  const run = (conclusion: string | null, created_at: string, status = "completed") => ({
    status,
    conclusion,
    created_at,
    html_url: "https://github.com/dono/repo/actions/runs/1",
  });
  const resp = (...runs: unknown[]) => ({ total_count: runs.length, workflow_runs: runs });

  it("execução com failure gera alerta", () => {
    expect(ultimaExecucaoDoBackup(resp(run("failure", "2026-12-02T04:29:00Z")))).toEqual({
      status: "falhou",
      em: "2026-12-02T04:29:00Z",
      resultado: "failure",
      link: "https://github.com/dono/repo/actions/runs/1",
    });
  });

  it("execução com success não gera alerta", () => {
    expect(ultimaExecucaoDoBackup(resp(run("success", "2026-12-02T04:29:00Z")))).toMatchObject({
      status: "ok",
    });
  });

  it("vale a mais recente: falha antiga seguida de sucesso não alerta", () => {
    const r = resp(run("failure", "2026-12-01T04:00:00Z"), run("success", "2026-12-02T04:00:00Z"));
    expect(ultimaExecucaoDoBackup(r)).toMatchObject({ status: "ok" });
  });

  it.each(["cancelled", "timed_out", "startup_failure"])("%s também é falha", (c) => {
    expect(ultimaExecucaoDoBackup(resp(run(c, "2026-12-02T04:00:00Z")))).toMatchObject({
      status: "falhou",
      resultado: c,
    });
  });

  it("execução ainda rodando ou pulada não conta: vale a anterior", () => {
    const r = resp(
      run("failure", "2026-12-01T04:00:00Z"),
      run(null, "2026-12-03T04:00:00Z", "in_progress"),
      run("skipped", "2026-12-02T04:00:00Z"),
    );
    expect(ultimaExecucaoDoBackup(r)).toMatchObject({
      status: "falhou",
      em: "2026-12-01T04:00:00Z",
    });
  });

  it("resposta fora do formato ou sem execução: desconhecido, sem alerta", () => {
    expect(ultimaExecucaoDoBackup(null)).toEqual({ status: "desconhecido" });
    expect(ultimaExecucaoDoBackup({ message: "API rate limit exceeded" })).toEqual({
      status: "desconhecido",
    });
    expect(ultimaExecucaoDoBackup(resp())).toEqual({ status: "desconhecido" });
  });

  it("e-mail da falha diz quando, o resultado e o link da execução, sem dado pessoal", () => {
    const m = backupFalhouEmail(
      {
        em: "2026-12-02T04:29:00Z",
        resultado: "failure",
        link: "https://github.com/dono/repo/actions/runs/1",
      },
      "dono/repo",
    );
    expect(m.subject).toMatch(/backup/i);
    expect(m.text).toContain("02/12/2026");
    expect(m.text).toContain("https://github.com/dono/repo/actions/runs/1");
    expect(m.text).not.toMatch(/@/);
  });
});
