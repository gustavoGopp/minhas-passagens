// O agendador dividido em partes (issue 63): o que cada pessoa tem para receber, sem banco.
// O caminho inteiro, com envio e registro, está em tests/integracao/agendador.test.ts.
import { describe, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/profiles/repo";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";

vi.mock("server-only", () => ({}));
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
  gmailVencidoDe: () => (o.gmailVencido ? { connected_at: o.gmailVencido } : undefined),
});
const chaves = (...a: Parameters<typeof avisosDaPessoa>) =>
  avisosDaPessoa(...a).map((e) => e.key.split(":")[0]);

describe("avisos de uma pessoa", () => {
  it("check-in aberto, só para a dona da passagem", () => {
    expect(chaves(perfil(), dados(), NOW)).toContain("checkin-open");
    // A Bia não tem viagem: nada do voo da Ana chega a ela.
    expect(avisosDaPessoa(perfil({ id: "bia" }), dados(), NOW)).toEqual([]);
  });

  it("feriado perto do voo não vira aviso (exemplo 14, aprovado em 26/12/2026)", () => {
    const r = chaves(perfil(), dados(), NOW);
    expect(r.filter((k) => /holiday|weekend/.test(k))).toEqual([]);
  });

  it("Gmail desconectado também avisa, com o botão para religar (exemplo 15)", () => {
    const [aviso] = avisosDaPessoa(
      perfil({ id: "ana" }),
      dados({ gmailVencido: "2027-04-01T00:00:00Z" }),
      NOW,
    ).filter((e) => e.key.startsWith("gmail-expired"));
    expect(aviso.botoes).toEqual([{ rotulo: "Reconectar", href: "/app/ajustes?ver=gmail" }]);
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
