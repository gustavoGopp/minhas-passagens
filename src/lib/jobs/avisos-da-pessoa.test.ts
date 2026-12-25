// O agendador dividido em partes (issue 63): o que cada pessoa tem para receber, sem banco.
// O caminho inteiro, com envio e registro, está em tests/integracao/agendador.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/profiles/repo";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";

vi.mock("server-only", () => ({}));
const registrarFalha = vi.fn();
vi.mock("@/lib/falhas", () => ({ registrarFalha: (...a: unknown[]) => registrarFalha(...a) }));
const { feriadoQuebrado } = vi.hoisted(() => ({ feriadoQuebrado: { valor: false } }));
vi.mock("@/lib/notify/holiday-events", async (original) => {
  const real = await original<typeof import("@/lib/notify/holiday-events")>();
  return {
    ...real,
    holidayEvents: (e: Parameters<typeof real.holidayEvents>[0]) => {
      if (feriadoQuebrado.valor) throw new Error("feriado quebrado");
      return real.holidayEvents(e);
    },
  };
});

const { avisosDaPessoa, emSilencio } = await import("./avisos-da-pessoa");
const { porPessoa } = await import("./dados-do-ciclo");

const NOW = "2027-04-19T15:00:00.000Z"; // segunda, meio-dia em Brasília
const perfil = (o: Partial<Profile> = {}) =>
  ({ id: "ana", timezone: "America/Sao_Paulo", home_city: "Rio de Janeiro", ...o }) as Profile;
const passagem = { id: "b1", user_id: "ana", status: "active", airline: "G3" } as BookingRow & {
  user_id: string;
};
// Quarta, 21/04, é Tiradentes; o check-in da Gol abre 48 horas antes.
const voo = {
  id: "f1",
  user_id: "ana",
  booking_id: "b1",
  airline: "G3",
  origin: "SDU",
  destination: "CGH",
  departs_at: "2027-04-21T12:00:00.000Z",
  arrives_at: null,
  checkin_done: false,
} as FlightRow & { user_id: string };

const dados = (o: { gmailVencido?: string } = {}) => ({
  voosDe: porPessoa([voo]),
  passagensDe: porPessoa([passagem]),
  creditosDe: () => [],
  monitoresDe: () => [],
  ajustesDe: () => [],
  gmailVencidoDe: () => (o.gmailVencido ? { connected_at: o.gmailVencido } : undefined),
});
const chaves = async (...a: Parameters<typeof avisosDaPessoa>) =>
  (await avisosDaPessoa(...a)).map((e) => e.key.split(":")[0]);

beforeEach(() => {
  feriadoQuebrado.valor = false;
  registrarFalha.mockReset();
});

describe("avisos de uma pessoa", () => {
  it("check-in aberto e feriado perto do voo, só para a dona da passagem", async () => {
    const r = await chaves(perfil(), dados(), NOW);
    expect(r).toContain("checkin-open");
    expect(r.some((k) => k.startsWith("holiday"))).toBe(true);
    // A Bia não tem viagem: nada do voo da Ana chega a ela.
    const bia = await avisosDaPessoa(perfil({ id: "bia" }), dados(), NOW);
    expect(bia.filter((e) => /checkin|holiday|f1|b1/.test(e.key))).toEqual([]);
  });

  it("erro nos feriados não segura o check-in, e fica registrado", async () => {
    feriadoQuebrado.valor = true;
    const r = await chaves(perfil(), dados(), NOW);
    expect(r).toContain("checkin-open");
    expect(r.some((k) => k.startsWith("holiday"))).toBe(false);
    expect(registrarFalha).toHaveBeenCalledExactlyOnceWith(
      "agendador:feriados",
      expect.objectContaining({ message: "feriado quebrado" }),
    );
  });

  it("Gmail desconectado também avisa", async () => {
    const semNada = await chaves(perfil(), dados(), NOW);
    const r = await chaves(perfil(), dados({ gmailVencido: "2027-04-01T00:00:00Z" }), NOW);
    expect(r).toHaveLength(semNada.length + 1);
  });

  it("janela silenciosa: vale a hora da pessoa, não a do servidor", () => {
    const p = perfil({ quiet_hours_start: "22:00", quiet_hours_end: "07:00" } as Partial<Profile>);
    expect(emSilencio(p, "2027-04-19T15:00:00.000Z")).toBe(false);
    expect(emSilencio(p, "2027-04-19T02:00:00.000Z")).toBe(true); // 23h em Brasília
    expect(emSilencio(p, "2027-04-19T23:00:00.000Z")).toBe(false); // 20h em Brasília
  });
});

it("porPessoa: cada um só recebe as próprias linhas, na ordem em que vieram", () => {
  const de = porPessoa([
    { user_id: "ana", n: 1 },
    { user_id: "bia", n: 2 },
    { user_id: "ana", n: 3 },
  ]);
  expect(de("ana").map((l) => l.n)).toEqual([1, 3]);
  expect(de("bia").map((l) => l.n)).toEqual([2]);
  expect(de("caio")).toEqual([]);
  expect(porPessoa(null)("ana")).toEqual([]);
});
