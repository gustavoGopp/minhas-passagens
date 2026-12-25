import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getConfig = vi.fn();
const sendEmailDetailed = vi.fn();
vi.mock("@/lib/notify/config", async (original) => ({
  ...(await original<typeof import("@/lib/notify/config")>()),
  getConfig: (...a: unknown[]) => getConfig(...a),
  claimInterval: (...a: unknown[]) => claimInterval(...a),
}));
const claimInterval = vi.fn();
vi.mock("@/lib/notify/email", () => ({
  sendEmailDetailed: (...a: unknown[]) => sendEmailDetailed(...a),
}));
vi.mock("@/lib/falhas", () => ({ registrarFalha: vi.fn(), falhasDesde: vi.fn() }));

const { GET } = await import("./route");
const chamar = () =>
  GET(
    new Request("http://127.0.0.1/api/jobs/watchdog", {
      headers: { authorization: "Bearer segredo" },
    }) as never,
  );

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "segredo");
  vi.stubEnv("DONO_EMAIL", "dono@exemplo.com");
  vi.stubEnv("RESEND_API_KEY", "chave-ficticia");
  getConfig.mockRejectedValue(new Error("Falha ao ler app_config: fetch failed"));
  sendEmailDetailed.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("banco fora do ar: manda o alerta só com o que está nas variáveis", async () => {
  const res = await chamar();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false, banco: "fora", emailed: true });
  const [para, assunto, texto] = sendEmailDetailed.mock.calls[0];
  expect(para).toBe("dono@exemplo.com");
  expect(assunto).toMatch(/banco/);
  expect(texto.split(" ")).toContain("https://supabase.com/dashboard");
});

it("banco que cai depois da primeira leitura: avisa também", async () => {
  getConfig.mockResolvedValue({ last_tick_at: "2026-01-01T00:00:00Z" });
  claimInterval.mockRejectedValue(new Error("fetch failed"));
  expect((await chamar()).status).toBe(503);
  expect(sendEmailDetailed).toHaveBeenCalledOnce();
});

it("banco que não responde nem recusa: desiste e avisa", async () => {
  vi.useFakeTimers();
  getConfig.mockReturnValue(new Promise(() => undefined));
  const res = chamar();
  await vi.advanceTimersByTimeAsync(20_000);
  expect((await res).status).toBe(503);
  expect(sendEmailDetailed).toHaveBeenCalledOnce();
});

it("sem e-mail do dono ou sem chave nas variáveis: não quebra e diz que não avisou", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  expect(await (await chamar()).json()).toEqual({ ok: false, banco: "fora", emailed: false });
  vi.stubEnv("RESEND_API_KEY", "chave-ficticia");
  vi.stubEnv("DONO_EMAIL", "não é e-mail");
  expect(await (await chamar()).json()).toEqual({ ok: false, banco: "fora", emailed: false });
  expect(sendEmailDetailed).not.toHaveBeenCalled();
});
