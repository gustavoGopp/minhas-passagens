// Fluxo: o vigia diário manda os alertas ao dono definido por DONO_EMAIL (pedido do
// dono em 30/11: ele passou a usar uma conta nova, e a regra antiga, "a conta mais
// antiga", mandava os alertas para a conta que ele não usa). Sem a variável, vale a
// regra antiga; com valor que não é e-mail ou que não acha conta, nenhum e-mail sai
// e a falha fica no registro.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { registrarFalha } = await import("@/lib/falhas");
const { GET: vigia } = await import("@/app/api/jobs/watchdog/route");

const SEGREDO = "segredo-do-vigia-de-teste";
const ORIGEM = `teste-dono:${Date.now()}`;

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

/** Uma falha recente e o alerta de falhas ainda não enviado hoje: o vigia vai avisar o dono. */
async function prepararAlerta() {
  await admin().from("app_config").delete().eq("key", "falhas_alert_at");
  await registrarFalha(ORIGEM, new Error("falha de teste"));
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
  vi.stubEnv("BACKUP_GITHUB_REPO", "");
  await admin().from("app_config").upsert({ key: "last_tick_at", value: new Date().toISOString() });
  // A conta nova é a mais recente: pela regra antiga, ela nunca seria o dono.
  nova = await novaPessoa("dono-novo");
});

beforeEach(() => {
  instalarRedeFalsa({ "api.resend.com": () => json({ id: "email-ficticio" }) });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin().from("registro_falhas").delete().like("origem", "teste-dono:%");
  await admin().from("registro_falhas").delete().eq("origem", "vigia:dono");
  await admin().from("app_config").delete().eq("key", "falhas_alert_at");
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
});
