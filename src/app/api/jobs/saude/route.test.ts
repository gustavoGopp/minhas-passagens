import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));
const getConfig = vi.fn();
vi.mock("@/lib/notify/config", () => ({ getConfig: (...a: unknown[]) => getConfig(...a) }));

const { GET } = await import("./route");
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

it("banco e agendador em dia: 200", async () => {
  getConfig.mockResolvedValue({ last_tick_at: ha(4) });
  const res = await GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, banco: "ok", agendador: "ok" });
});

it("agendador parado: 503", async () => {
  getConfig.mockResolvedValue({ last_tick_at: ha(45) });
  const res = await GET();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false, banco: "ok", agendador: "parado" });
});

it("banco fora: 503, sem o texto do erro na resposta pública", async () => {
  getConfig.mockRejectedValue(new Error("detalhe interno"));
  const res = await GET();
  expect(res.status).toBe(503);
  expect(await res.text()).not.toContain("detalhe");
});
