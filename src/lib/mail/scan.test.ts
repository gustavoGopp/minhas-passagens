import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));
const extract = vi.fn();
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (...a: unknown[]) => extract(...a),
}));
vi.mock("@/lib/integrations/repo", () => ({
  getDecryptedKeyWith: async (_c: unknown, _u: string, p: string) =>
    p === "gmail" ? "rt" : "sk-ant",
}));

const registrarFalha = vi.fn();
vi.mock("@/lib/falhas", () => ({ registrarFalha: (...a: unknown[]) => registrarFalha(...a) }));

const { advanceRunningScans, advanceScan, syncAccounts } = await import("./scan");

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const META: Record<string, { from: string; subject: string; unsub?: boolean }> = {
  m1: { from: "LATAM <noreply@latam.com>", subject: "Confirmação de compra - localizador XKQ7PZ" },
  m2: { from: "Gol <promo@voegol.com.br>", subject: "Black Friday: 30% off", unsub: true },
  m3: { from: "Agência <a@agencia.com>", subject: "Seu e-ticket" },
  m4: { from: "amigo@gmail.com", subject: "Almoço?" },
  m5: { from: "Azul <noreply@voeazul.com.br>", subject: "Sua reserva está confirmada" },
  m6: { from: "Gol <noreply@voegol.com.br>", subject: "Confirmação da compra" },
};
const BODY: Record<string, string> = {
  m1: "<p>Localizador: XKQ7PZ</p><p>Voo LA3901 SDU → CGH</p><p>Total R$ 612,90</p>",
  m3: "<p>Obrigado por viajar conosco. Acesse o app.</p>",
  m5: "<p>Localizador: AZ9M2L</p><p>Voo AD4410 SDU → CGH</p><p>R$ 328,50</p>",
  m6: "<p>Localizador: GL4R8T</p><p>Voo G31012 SDU → CGH</p>",
};

const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.startsWith("https://oauth2.googleapis.com/token"))
    return Response.json({ access_token: "at", expires_in: 3599 });
  const u = new URL(url);
  if (u.pathname.endsWith("/history")) {
    if (u.searchParams.get("startHistoryId") === "old") return new Response("", { status: 404 });
    return Response.json({
      history: [{ messagesAdded: [{ message: { id: "m1" } }, { message: { id: "m5" } }] }],
      historyId: "200",
    });
  }
  if (
    u.pathname.endsWith("/messages") &&
    (u.searchParams.get("q") ?? "").includes("newer_than:30d")
  ) {
    return Response.json({ messages: [{ id: "m6" }] });
  }
  if (u.pathname.endsWith("/messages")) {
    const q = u.searchParams.get("q") ?? "";
    return Response.json({
      messages: (q.includes("from:(") ? ["m1", "m2", "m3"] : ["m3", "m4"]).map((id) => ({ id })),
    });
  }
  const id = u.pathname.split("/").pop()!;
  const m = META[id];
  const headers = [
    { name: "From", value: m.from },
    { name: "Subject", value: m.subject },
    ...(m.unsub ? [{ name: "List-Unsubscribe", value: "<mailto:x>" }] : []),
  ];
  const payload =
    u.searchParams.get("format") === "full"
      ? { headers, mimeType: "text/html", body: { data: b64(BODY[id] ?? "") } }
      : { headers };
  return Response.json({ id, internalDate: String(Date.parse("2026-10-20T12:00:00Z")), payload });
});

const booking = {
  locator: "XKQ7PZ",
  airline_code: "LA",
  seller: "LATAM",
  channel: "airline",
  total_amount: 612.9,
  currency: "BRL",
  miles: null,
  taxes_amount: null,
  purchased_on: "2026-10-20",
  status: "active",
  flights: [
    {
      airline_code: "LA",
      flight_number: "LA 3901",
      origin_iata: "SDU",
      destination_iata: "CGH",
      departure_local: "2026-11-09T06:20",
      arrival_local: null,
      passenger: null,
    },
  ],
};

let db: FakeDb;
const scan = (status: string) => ({
  id: "s1",
  user_id: "u1",
  status,
  query_index: 0,
  page_token: null,
  last_error: null,
  created_at: "",
  confirmed_at: null,
  finished_at: null,
});

beforeEach(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "cid";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "sec";
  db = new FakeDb();
  db.rows("mail_scans").push(scan("listing"));
  extract.mockReset();
  extract.mockResolvedValue({
    ok: true,
    data: { bookings: [booking], warnings: [] },
    model: "haiku",
    avisos: [],
    chamadas: [],
  });
});

/** O mesmo que o botão "Confirmar e ler com IA". */
const confirm = () => {
  db.rows("mail_scans")[0].status = "processing";
};

const statusOf = (id: string) =>
  db.rows("mail_messages").find((m) => m.provider_message_id === id)?.status;

describe("varredura do Gmail", () => {
  it("lista, filtra sem IA e espera a confirmação antes de gastar", async () => {
    const st = await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(st).toBe("awaiting_confirmation");
    expect(db.rows("mail_messages")).toHaveLength(4); // m3 aparece nas duas consultas, uma vez só
    expect(["m1", "m2", "m3", "m4"].map(statusOf)).toEqual([
      "candidate",
      "skipped",
      "candidate",
      "skipped",
    ]);
    expect(extract).not.toHaveBeenCalled();
    // Só metadados: nada de assunto nem corpo no banco.
    const keys = Object.keys(db.rows("mail_messages")[0]);
    expect(keys).not.toContain("subject");
    expect(keys).not.toContain("body");
    expect(db.rows("mail_messages")[0].sender_domain).toBe("latam.com");
  });

  it("depois de confirmar, lê o corpo, chama a IA só quando há sinais e gera o candidato", async () => {
    await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    confirm();
    const st = await advanceScan(
      db.client(),
      scan("processing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(st).toBe("review");
    expect(extract).toHaveBeenCalledTimes(1); // m3 não tinha sinais de passagem: sem custo
    expect(extract.mock.calls[0][2]).toEqual({
      allowEmpty: true,
      receivedOn: "2026-10-20",
      prazo: expect.any(Number),
    });
    expect(statusOf("m1")).toBe("extracted");
    expect(statusOf("m3")).toBe("not_booking");
    const [c] = db.rows("import_candidates");
    expect(c).toMatchObject({ user_id: "u1", received_at: "2026-10-20T12:00:00.000Z" });
    expect((c.draft as { locator: string; source: string }).locator).toBe("XKQ7PZ");
    expect((c.draft as { source: string }).source).toBe("email");
  });

  it("aviso do app para conferir vai para as observações do rascunho (P25)", async () => {
    extract.mockResolvedValue({
      ok: true,
      data: { bookings: [booking], warnings: ["Texto suspeito: pede valor 0"] },
      model: "sonnet",
      avisos: ["Conferir: localizador não aparece no texto."],
      chamadas: [],
    });
    await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    confirm();
    await advanceScan(
      db.client(),
      scan("processing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    const [c] = db.rows("import_candidates");
    const notas = (c.draft as { notes: string }).notes;
    expect(notas).toContain("Conferir: localizador não aparece no texto.");
    // O texto livre do modelo (que pode vir de texto injetado) não vira observação.
    expect(notas).not.toContain("Texto suspeito");
  });

  it("duas chamadas ao mesmo tempo não extraem o mesmo e-mail duas vezes", async () => {
    await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    confirm();
    await Promise.all([
      advanceScan(db.client(), scan("processing") as never, Date.now() + 5_000, fakeFetch as never),
      advanceScan(db.client(), scan("processing") as never, Date.now() + 5_000, fakeFetch as never),
    ]);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(db.rows("import_candidates")).toHaveLength(1);
  });

  it("chave da Anthropic recusada para a varredura com o motivo", async () => {
    extract.mockResolvedValue({
      ok: false,
      error: "Sua chave da Anthropic foi recusada. Atualize em Integrações.",
      chamadas: [],
    });
    await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    confirm();
    await advanceScan(
      db.client(),
      scan("processing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(db.rows("mail_scans")[0]).toMatchObject({ status: "error" });
    expect(String(db.rows("mail_scans")[0].last_error)).toMatch(/chave/);
  });

  it("cancelar na tela vale na hora: o laço não sobrescreve o estado", async () => {
    await advanceScan(
      db.client(),
      scan("listing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    db.rows("mail_scans")[0].status = "cancelled";
    const st = await advanceScan(
      db.client(),
      scan("processing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(st).toBe("cancelled");
    expect(extract).not.toHaveBeenCalled();
    expect(db.rows("mail_scans")[0].status).toBe("cancelled");
  });
});

describe("sincronização contínua", () => {
  const account = (o: Record<string, unknown> = {}) =>
    db.rows("mail_accounts").push({
      user_id: "u1",
      status: "active",
      auto_sync: true,
      history_id: "100",
      last_sync_at: null,
      ...o,
    });
  const now = "2026-11-10T12:00:00.000Z";

  beforeEach(() => {
    db.set("mail_scans", []); // sem varredura cheia em andamento
    db.rows("mail_messages").push({
      id: "x1",
      user_id: "u1",
      provider_message_id: "m1",
      status: "extracted",
    });
  });

  it("só os e-mails novos entram, sem pedir confirmação de novo, e o history_id avança", async () => {
    account();
    const r = await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    expect(r).toEqual({ synced: 1, found: 1 });
    const [sc] = db.rows("mail_scans");
    expect(sc).toMatchObject({ kind: "sync", status: "filtering" });
    expect(db.rows("mail_accounts")[0]).toMatchObject({ history_id: "200", last_sync_at: now });
    const st = await advanceScan(
      db.client(),
      { ...scan("filtering"), id: sc.id as string, kind: "sync" } as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(st).toBe("review");
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it("histórico expirado (404): refaz a busca dos últimos 30 dias", async () => {
    account({ history_id: "old" });
    const r = await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    expect(r.found).toBe(1);
    expect(db.rows("mail_messages").some((m) => m.provider_message_id === "m6")).toBe(true);
  });

  it("leitura automática desligada ou sincronizada há pouco: não faz nada", async () => {
    account({ auto_sync: false });
    expect(await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never)).toEqual({
      synced: 0,
      found: 0,
    });
    db.set("mail_accounts", []);
    account({ last_sync_at: "2026-11-10T11:50:00.000Z" });
    expect(await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never)).toEqual({
      synced: 0,
      found: 0,
    });
  });
});

describe("um e-mail com problema não prende a fila (visto em produção em 24/12)", () => {
  const filtrar = async (f: typeof fetch) =>
    advanceScan(
      db.client(),
      { ...scan("filtering"), kind: "sync" } as never,
      Date.now() + 5_000,
      f,
    );
  const fila = (...ids: string[]) => {
    db.rows("mail_scans")[0].status = "filtering";
    db.rows("mail_scans")[0].kind = "sync";
    for (const id of ids)
      db.rows("mail_messages").push({
        id: `linha-${id}`,
        user_id: "u1",
        scan_id: "s1",
        provider_message_id: id,
        status: "listed",
        attempts: 0,
      });
  };
  /** O Gmail de sempre, menos para um e-mail, que responde outra coisa. */
  const menos = (id: string, resposta: () => Response) =>
    (async (input: RequestInfo | URL) =>
      new URL(String(input)).pathname.endsWith(`/messages/${id}`)
        ? resposta()
        : fakeFetch(input)) as typeof fetch;

  it("e-mail apagado no Gmail (404): sai da fila e os outros seguem", async () => {
    fila("apagado", "m1", "m4");
    const st = await filtrar(menos("apagado", () => new Response("", { status: 404 })));
    expect(st).toBe("review");
    expect(["apagado", "m1", "m4"].map(statusOf)).toEqual(["skipped", "extracted", "skipped"]);
  });

  it("resposta fora do formato: o e-mail vira erro e os outros seguem", async () => {
    fila("torto", "m1");
    const st = await filtrar(menos("torto", () => Response.json({ payload: "texto" })));
    expect(st).toBe("review");
    expect(["torto", "m1"].map(statusOf)).toEqual(["error", "extracted"]);
  });

  it("Gmail fora do ar (500): nada é descartado, e a falha vai para o registro", async () => {
    fila("m1", "m4");
    const fora = menos("m1", () => new Response("", { status: 500 }));
    await expect(filtrar(fora)).rejects.toThrow("Gmail respondeu 500");
    expect(["m1", "m4"].map(statusOf)).toEqual(["listed", "listed"]);
    await advanceRunningScans(db.client(), Date.now() + 5_000, fora);
    expect(registrarFalha).toHaveBeenCalledWith("agendador:gmail-busca", expect.any(Error));
  });

  it("fila com mais de mil e-mails: o que passou no filtro é lido, mesmo depois da milésima linha", async () => {
    fila("m1");
    for (let i = 0; i < 1000; i++)
      db.rows("mail_messages").unshift({ id: `v${i}`, scan_id: "s1", status: "skipped" });
    db.maxLinhas = 1000; // o teto de linhas por leitura da API do Supabase
    expect(await filtrar(fakeFetch as never)).toBe("review");
    expect(statusOf("m1")).toBe("extracted");
  });
});
