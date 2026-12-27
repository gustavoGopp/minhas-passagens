// Fluxo: a limpeza diária do agendador pausa o monitor de datas que já passaram e não mexe
// nos outros (issue 133).
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { admin, instalarRedeFalsa, json, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { setConfig } = await import("@/lib/notify/config");
const { runTick } = await import("@/lib/jobs/tick");

const AGORA = "2027-03-01T15:00:00Z";
let ana: PessoaTeste;

beforeAll(async () => {
  instalarRedeFalsa({ "oauth2.googleapis.com": () => json({ error: "invalid_grant" }, 400) });
  ana = await novaPessoa("vencido-ana");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  if (ana) await admin().auth.admin.deleteUser(ana.id);
});

it("pausa só o de datas passadas", async () => {
  const janela = { from: "00:00", to: "23:59" };
  const monitor = (name: string, rule: object, kind = "dates") => ({
    long_weekend: null as string | null,
    user_id: ana.id,
    name,
    kind,
    rule,
    origin: "SDU",
    destination: "CGH",
    target_cents: 25000,
    // Longe, para o ciclo não checar preço nenhum.
    next_check_at: "2027-06-01T10:00:00Z",
  });
  const datas = (...dias: string[]) => ({
    kind: "dates",
    ranges: dias.map((d) => ({ start: d, end: d, ...janela })),
  });
  const criados = await admin()
    .from("price_monitors")
    .insert([
      // Nasceu de um feriadão, mas a pessoa trocou as datas: não é pausado.
      { ...monitor("era feriadão", datas("2027-04-02")), long_weekend: "2027-02-06" },
      monitor("passou", datas("2027-02-10", "2027-02-12")),
      // A busca para outra pessoa também se encerra sozinha (aba Pessoas, exemplo 12).
      { ...monitor("passou, da mãe", datas("2027-02-12")), para: "Mãe" },
      monitor("ainda vem", datas("2027-02-10", "2027-04-02")),
      monitor("semanal", { kind: "weekly", slots: [{ weekday: 1, ...janela }] }, "weekly"),
    ]);
  expect(criados.error).toBeNull();
  await setConfig({ retention_last_run: "2027-02-28" });

  const r = await runTick({ now: AGORA });
  expect(r.retention).not.toHaveProperty("error");

  const { data, error } = await admin()
    .from("price_monitors")
    .select("name, active, next_check_at")
    .eq("user_id", ana.id)
    .order("name");
  expect(error).toBeNull();
  expect(data?.map((m) => [m.name, m.active, m.next_check_at !== null])).toEqual([
    ["ainda vem", true, true],
    ["era feriadão", true, true],
    ["passou", false, false],
    ["passou, da mãe", false, false],
    ["semanal", true, true],
  ]);
});
