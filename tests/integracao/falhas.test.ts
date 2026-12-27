// Fluxo: falha do servidor vai para o registro no banco (P23; decisão do dono de 27/11: só no
// banco, sem Sentry), que guarda 30 dias. O vigia diário conta as falhas, sem e-mail: exemplo 16,
// aprovado pelo dono em 26/12/2026, no lugar do resumo por e-mail de 27/11.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, rede } from "./apoio";

vi.mock("server-only", () => ({}));

const { registrarFalha, limparFalhasAntigas } = await import("@/lib/falhas");
const { GET: vigia } = await import("@/app/api/jobs/watchdog/route");

const SEGREDO = "segredo-do-vigia-de-teste";
const ORIGEM = `teste:${Date.now()}`;

async function minhasFalhas() {
  const { data, error } = await admin()
    .from("registro_falhas")
    .select("origem, mensagem, criado_em")
    .like("origem", "teste:%");
  expect(error).toBeNull();
  return data ?? [];
}

function chamarVigia() {
  return vigia(
    new Request("http://127.0.0.1/api/jobs/watchdog", {
      headers: { authorization: `Bearer ${SEGREDO}` },
    }) as never,
  );
}

beforeAll(async () => {
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.stubEnv("RESEND_API_KEY", "chave-resend-ficticia");
  vi.stubEnv("BACKUP_GITHUB_REPO", "");
  const db = admin();
  // Agendador em dia (o vigia não reconcilia).
  await db.from("app_config").upsert({ key: "last_tick_at", value: new Date().toISOString() });
  await db.from("registro_falhas").delete().like("origem", "teste:%");
});

beforeEach(() => {
  instalarRedeFalsa({ "api.resend.com": () => json({ id: "email-ficticio" }) });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await admin().from("registro_falhas").delete().like("origem", "teste:%");
});

describe("registro de falhas", () => {
  it("a falha fica gravada, com a mensagem curta e o e-mail escondido", async () => {
    await registrarFalha(ORIGEM, new Error("Falha ao salvar: conta fulano@example.com"));
    const linhas = await minhasFalhas();
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      origem: ORIGEM,
      mensagem: "Falha ao salvar: conta f***@example.com",
    });
  });

  it("o vigia diário conta as falhas e não manda e-mail", async () => {
    const r = await chamarVigia();
    expect(r.status).toBe(200);
    expect((await r.json()).falhas.total).toBeGreaterThanOrEqual(1);
    expect(rede.para("api.resend.com")).toHaveLength(0);
  });

  it("falhas com mais de 30 dias saem na limpeza; as recentes ficam", async () => {
    const velha = new Date(Date.now() - 31 * 86_400_000).toISOString();
    expect(
      (
        await admin()
          .from("registro_falhas")
          .insert({ origem: ORIGEM, mensagem: "antiga", criado_em: velha })
      ).error,
    ).toBeNull();
    expect(await minhasFalhas()).toHaveLength(2);
    expect(await limparFalhasAntigas(new Date().toISOString())).toBeGreaterThanOrEqual(1);
    const restantes = await minhasFalhas();
    expect(restantes.map((l) => l.mensagem)).toEqual(["Falha ao salvar: conta f***@example.com"]);
  });
});
