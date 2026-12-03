// Fluxo (PR 5 do plano de 02/12, M1): o ensaio de restauração de 02/12 falhou e o
// vigia não avisou, porque só olhava a data da última cópia. Agora ele confere o
// resultado da última execução do workflow de backup: falha gera e-mail ao dono;
// sucesso não gera.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { GET: vigia } = await import("@/app/api/jobs/watchdog/route");

const SEGREDO = "segredo-do-vigia-de-teste";
let dono: PessoaTeste;

function chamarVigia() {
  return vigia(
    new Request("http://127.0.0.1/api/jobs/watchdog", {
      headers: { authorization: `Bearer ${SEGREDO}` },
    }) as never,
  );
}

/** GitHub falso: cópia de backup de hoje e a última execução com o resultado dado. */
function github(conclusao: string) {
  const agora = new Date().toISOString();
  instalarRedeFalsa({
    "api.resend.com": () => json({ id: "email-ficticio" }),
    "api.github.com": (url) =>
      url.pathname.endsWith("/artifacts")
        ? json({ artifacts: [{ name: "supabase-backup", expired: false, created_at: agora }] })
        : json({
            workflow_runs: [
              {
                status: "completed",
                conclusion: conclusao,
                created_at: agora,
                html_url: "https://github.com/dono-ficticio/repo/actions/runs/1",
              },
            ],
          }),
  });
}

/** Assuntos dos e-mails de backup (o resumo de falhas do vigia é outro aviso). */
const assuntos = () =>
  rede
    .para("api.resend.com")
    .map((c) => (JSON.parse(c.corpo) as { subject: string }).subject)
    .filter((s) => /backup/i.test(s));

beforeAll(async () => {
  dono = await novaPessoa("dono-backup");
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.stubEnv("RESEND_API_KEY", "chave-resend-ficticia");
  vi.stubEnv("BACKUP_GITHUB_REPO", "dono-ficticio/repo");
  vi.stubEnv("DONO_EMAIL", dono.email);
  await admin().from("app_config").upsert({ key: "last_tick_at", value: new Date().toISOString() });
});

beforeEach(async () => {
  await admin()
    .from("app_config")
    .delete()
    .in("key", ["backup_falha_alert_at", "backup_alert_at", "falhas_alert_at"]);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin()
    .from("app_config")
    .delete()
    .in("key", ["backup_falha_alert_at", "backup_alert_at", "backup_checked_at"]);
});

describe("vigia e resultado do backup", () => {
  it("última execução com failure: o dono recebe o e-mail de backup que falhou", async () => {
    github("failure");
    const res = await chamarVigia();
    expect(res.status).toBe(200);
    expect(assuntos()).toContain("Minhas Passagens: o backup falhou");
    const corpo = (await res.json()) as { backup: { execucao: { status: string } } };
    expect(corpo.backup.execucao.status).toBe("falhou");
  });

  it("última execução com success: nenhum e-mail de backup", async () => {
    github("success");
    const res = await chamarVigia();
    expect(assuntos()).toEqual([]);
    const corpo = (await res.json()) as { backup: { execucao: { status: string } } };
    expect(corpo.backup.execucao.status).toBe("ok");
  });

  it("a mesma falha não gera um segundo e-mail no mesmo dia", async () => {
    github("failure");
    await chamarVigia();
    // O primeiro chamado avisa (revisão em sessão limpa: sem isto, o teste passaria
    // mesmo com o envio quebrado).
    expect(assuntos()).toEqual(["Minhas Passagens: o backup falhou"]);
    github("failure");
    await chamarVigia();
    expect(assuntos()).toEqual([]);
  });
});
