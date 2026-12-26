// Fluxo: o vigia diário manda os alertas ao dono definido por DONO_EMAIL (pedido do
// dono em 30/11: ele passou a usar uma conta nova, e a regra antiga, "a conta mais
// antiga", mandava os alertas para a conta que ele não usa). Sem a variável, vale a
// regra antiga; com valor que não é e-mail ou que não acha conta, nenhum e-mail sai
// e a falha fica no registro.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { GET: vigia } = await import("@/app/api/jobs/watchdog/route");

const SEGREDO = "segredo-do-vigia-de-teste";

let nova: PessoaTeste;

function chamarVigia() {
  return vigia(
    new Request("http://127.0.0.1/api/jobs/watchdog", {
      headers: { authorization: `Bearer ${SEGREDO}` },
    }) as never,
  );
}

function destinatarios() {
  return rede.para("api.resend.com").flatMap((c) => (JSON.parse(c.corpo) as { to: string[] }).to);
}

/** GitHub falso: a cópia de hoje existe, mas a última execução do backup falhou. */
const backupQueFalhou = (url: URL) => {
  const created_at = new Date().toISOString();
  return url.pathname.endsWith("/artifacts")
    ? json({ artifacts: [{ name: "supabase-backup", expired: false, created_at }] })
    : json({
        workflow_runs: [
          {
            status: "completed",
            conclusion: "failure",
            created_at,
            html_url: "https://github.com/dono-ficticio/repo/actions/runs/1",
          },
        ],
      });
};

/** O alerta do backup que falhou ainda não saiu hoje: o vigia vai avisar o dono. */
async function prepararAlerta() {
  await admin().from("app_config").delete().in("key", ["backup_falha_alert_at", "backup_alert_at"]);
}

async function falhasDe(origem: string) {
  const { data } = await admin().from("registro_falhas").select("mensagem").eq("origem", origem);
  return (data ?? []).map((l) => l.mensagem as string);
}

async function contaMaisAntiga() {
  const { data } = await admin()
    .from("profiles")
    .select("email")
    .order("created_at")
    .limit(1)
    .single();
  return data!.email as string;
}

beforeAll(async () => {
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.stubEnv("RESEND_API_KEY", "chave-resend-ficticia");
  vi.stubEnv("BACKUP_GITHUB_REPO", "dono-ficticio/repo");
  await admin().from("app_config").upsert({ key: "last_tick_at", value: new Date().toISOString() });
  // A conta nova é a mais recente: pela regra antiga, ela nunca seria o dono.
  nova = await novaPessoa("dono-novo");
});

beforeEach(() => {
  instalarRedeFalsa({
    "api.github.com": backupQueFalhou,
    "api.resend.com": () => json({ id: "email-ficticio" }),
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin().from("registro_falhas").delete().eq("origem", "vigia:dono");
  await admin().from("registro_falhas").delete().eq("origem", "vigia:envio");
  await admin()
    .from("app_config")
    .delete()
    .in("key", ["backup_falha_alert_at", "backup_alert_at", "backup_checked_at"]);
});

describe("dono da instância por configuração", () => {
  it("com DONO_EMAIL, o alerta vai para essa conta, mesmo não sendo a mais antiga", async () => {
    vi.stubEnv("DONO_EMAIL", `  ${nova.email.toUpperCase()} `);
    await prepararAlerta();
    expect((await chamarVigia()).status).toBe(200);
    expect(destinatarios()).toEqual([nova.email]);
  });

  it("sem DONO_EMAIL, vale a regra antiga: a conta mais antiga", async () => {
    vi.stubEnv("DONO_EMAIL", "");
    await prepararAlerta();
    await chamarVigia();
    expect(destinatarios()).toEqual([await contaMaisAntiga()]);
  });

  it("DONO_EMAIL que não é e-mail: nenhum alerta sai e a falha fica no registro", async () => {
    vi.stubEnv("DONO_EMAIL", "nao-e-email");
    await prepararAlerta();
    await chamarVigia();
    expect(destinatarios()).toEqual([]);
    const { data } = await admin()
      .from("registro_falhas")
      .select("mensagem")
      .eq("origem", "vigia:dono");
    expect(data?.map((l) => l.mensagem)).toContain("DONO_EMAIL não é um e-mail válido");
  });

  it("DONO_EMAIL que não acha conta: nenhum alerta sai, nem para a mais antiga", async () => {
    vi.stubEnv("DONO_EMAIL", "ninguem-com-este-email@example.com");
    await prepararAlerta();
    await chamarVigia();
    expect(destinatarios()).toEqual([]);
    const { data } = await admin()
      .from("registro_falhas")
      .select("mensagem")
      .eq("origem", "vigia:dono");
    expect(data?.map((l) => l.mensagem)).toContain("DONO_EMAIL não corresponde a nenhuma conta");
  });

  // Achado da revisão em sessão limpa: a chave do Resend pode estar só na conta antiga.
  it("sem chave do Resend para a conta do dono: nada sai e a falha de envio fica no registro", async () => {
    vi.stubEnv("DONO_EMAIL", nova.email);
    vi.stubEnv("RESEND_API_KEY", "");
    await prepararAlerta();
    await chamarVigia();
    vi.stubEnv("RESEND_API_KEY", "chave-resend-ficticia");
    expect(destinatarios()).toEqual([]);
    const falhas = await falhasDe("vigia:envio");
    expect(falhas).toContain("Alerta backup_falha_alert_at não enviado: unavailable");
    expect(falhas.join(" ")).not.toContain("@");
  });

  it("Resend só entrega ao e-mail da própria conta: a recusa fica no registro, sem o e-mail", async () => {
    vi.stubEnv("DONO_EMAIL", nova.email);
    instalarRedeFalsa({
      "api.github.com": backupQueFalhou,
      "api.resend.com": () =>
        json({ message: "You can only send testing emails to your own email address" }, 403),
    });
    await prepararAlerta();
    await chamarVigia();
    const falhas = await falhasDe("vigia:envio");
    expect(falhas).toContain("Alerta backup_falha_alert_at não enviado: own_email_only");
    expect(falhas.join(" ")).not.toContain("@");
  });
});
