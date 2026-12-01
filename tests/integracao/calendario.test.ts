// Fluxo: calendário no celular (refaz o PR 37). Um link secreto por pessoa; o banco
// guarda só a impressão digital (sha256). Quem tem o link vê os voos ativos daquela
// pessoa e de mais ninguém, sem localizador nem nome; gerar outro link mata o antigo.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { gerarLink, carregarCalendario } = await import("@/lib/calendar/feed");

const APP = "https://app.example.com";
const emDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

async function passagem(p: PessoaTeste, status: string, partida: string, origem = "SDU") {
  const db = admin();
  const b = await db
    .from("bookings")
    .insert({ user_id: p.id, locator: "TESTECAL", airline: "G3", status })
    .select("id")
    .single();
  if (b.error) throw b.error;
  const f = await db.from("flights").insert({
    booking_id: b.data.id,
    user_id: p.id,
    airline: "G3",
    flight_number: "G31234",
    origin: origem,
    destination: "CGH",
    departs_at: partida,
    arrives_at: new Date(Date.parse(partida) + 65 * 60_000).toISOString(),
    passenger: "Pessoa Fictícia",
  });
  if (f.error) throw f.error;
}

let ana: PessoaTeste;
let bruno: PessoaTeste;

beforeAll(async () => {
  ana = await novaPessoa("cal-ana");
  bruno = await novaPessoa("cal-bruno");
  await passagem(ana, "active", emDias(6));
  await passagem(ana, "cancelled", emDias(8), "GIG");
  await passagem(ana, "active", emDias(-400), "BSB");
  await passagem(bruno, "active", emDias(5), "POA");
});

afterAll(async () => {
  for (const p of [ana, bruno]) if (p) await admin().auth.admin.deleteUser(p.id);
});

const linhaDe = async (id: string) =>
  (await admin().from("calendar_feeds").select("*").eq("user_id", id).maybeSingle()).data;

describe("calendário no celular", () => {
  it("guarda só a impressão digital do link, nunca o link", async () => {
    const token = await gerarLink(ana.id, new Date().toISOString());
    const linha = await linhaDe(ana.id);
    expect(linha?.token_hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(linha)).not.toContain(token);
  });

  it("quem tem o link vê só os voos ativos daquela pessoa, sem localizador nem nome", async () => {
    const token = await gerarLink(ana.id, new Date().toISOString());
    const r = await carregarCalendario(`${token}.ics`, APP, new Date().toISOString());
    expect(r.status).toBe(200);
    const corpo = r.status === 200 ? r.body : "";
    expect(corpo.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(corpo).toContain("SUMMARY:SDU → CGH · G3 1234");
    expect(corpo).not.toMatch(/GIG|BSB|POA/); // cancelada, de mais de um ano e a do Bruno
    expect(corpo).not.toMatch(/TESTECAL|Pessoa Fictícia/);
  });

  it("gerar outro link mata o antigo na hora", async () => {
    const antigo = await gerarLink(ana.id, new Date().toISOString());
    const novo = await gerarLink(ana.id, new Date().toISOString());
    const agora = new Date().toISOString();
    expect((await carregarCalendario(antigo, APP, agora)).status).toBe(404);
    expect((await carregarCalendario(novo, APP, agora)).status).toBe(200);
  });

  it("link desconhecido ou fora do formato: não encontrado, sem dizer o motivo", async () => {
    const agora = new Date().toISOString();
    expect((await carregarCalendario("A".repeat(43), APP, agora)).status).toBe(404);
    expect((await carregarCalendario("nada", APP, agora)).status).toBe(404);
    expect((await carregarCalendario("", APP, agora)).status).toBe(404);
  });

  it("marca a última leitura uma vez por hora", async () => {
    const token = await gerarLink(ana.id, "2026-12-01T10:00:00.000Z");
    expect((await linhaDe(ana.id))?.last_fetched_at).toBeNull();
    await carregarCalendario(token, APP, "2026-12-01T12:00:00.000Z");
    const primeira = (await linhaDe(ana.id))?.last_fetched_at;
    expect(Date.parse(primeira)).toBe(Date.parse("2026-12-01T12:00:00.000Z"));
    await carregarCalendario(token, APP, "2026-12-01T12:30:00.000Z");
    expect((await linhaDe(ana.id))?.last_fetched_at).toBe(primeira);
  });

  it("desligado (linha apagada), o link para de funcionar", async () => {
    const token = await gerarLink(bruno.id, new Date().toISOString());
    await admin().from("calendar_feeds").delete().eq("user_id", bruno.id);
    expect((await carregarCalendario(token, APP, new Date().toISOString())).status).toBe(404);
  });
});
