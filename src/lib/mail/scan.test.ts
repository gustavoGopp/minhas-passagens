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

const { AVISO_EMAIL_CORTADO } = await import("@/lib/extract/extract");
const { advanceRunningScans, advanceScan, startScan } = await import("./scan");
const { syncAccounts } = await import("./sincronizacao");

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
  if (u.pathname.endsWith("/profile"))
    return Response.json({ emailAddress: "a@example.com", historyId: "900" });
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

  it("voucher da companhia: guarda para confirmar em Créditos, sem chamar a IA", async () => {
    META.m9 = { from: "Azul <noreply@voeazul-news.com.br>", subject: "Seu voucher chegou!" };
    BODY.m9 =
      "<p>Valor: R$ 200,00</p><p>N&ordm; do voucher: 100000000000000001</p><p>C&oacute;digo da Reserva: TESTE1</p><p>Data máxima para utilizar: 16/03/2027.</p>";
    db.rows("mail_messages").push({
      id: "msg9",
      user_id: "u1",
      scan_id: "s1",
      provider_message_id: "m9",
      status: "candidate",
      attempts: 0,
    });
    confirm();
    await advanceScan(
      db.client(),
      scan("processing") as never,
      Date.now() + 5_000,
      fakeFetch as never,
    );
    expect(extract).not.toHaveBeenCalled();
    expect(db.rows("import_candidates")).toMatchObject([
      {
        user_id: "u1",
        message_id: "msg9",
        draft: { voucher: { companhia: "Azul", valorCents: 20000, validade: "2027-03-16" } },
      },
    ]);
    expect(db.rows("mail_messages")[0]).toMatchObject({ status: "extracted", class: "credit" });
  });

  it.each([
    ["Seu voo foi alterado", ""],
    ["Comunicado Azul", "Seu voo foi alterado. "],
  ])(
    "mudança de voo com o voucher no mesmo e-mail (%s): guarda os dois",
    async (subject, frase) => {
      META.m9 = { from: "Azul <noreply@voeazul-news.com.br>", subject };
      BODY.m9 =
        `<p>${frase}</p>` +
        "<p>C&oacute;digo da Reserva: TESTE1 SDU CGH</p><p>Valor: R$ 200,00</p><p>N&ordm; do voucher: 100000000000000001</p>";
      db.rows("mail_messages").push({
        id: "msg9",
        user_id: "u1",
        scan_id: "s1",
        provider_message_id: "m9",
        status: "candidate",
        attempts: 0,
      });
      confirm();
      await advanceScan(
        db.client(),
        scan("processing") as never,
        Date.now() + 5_000,
        fakeFetch as never,
      );
      expect(extract).toHaveBeenCalledTimes(1);
      const [passagem, voucher] = db.rows("import_candidates").map((c) => c.draft);
      expect(passagem).toHaveProperty("legs");
      expect(voucher).toMatchObject({ voucher: { valorCents: 20000 } });
      expect(db.rows("mail_messages")[0]).toMatchObject({ status: "extracted", class: "change" });
    },
  );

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

  /** Lê um e-mail recebido em `recebido` e devolve a linha dele. */
  const lerUm = async (
    recebido: string,
    corpo = BODY.m5,
    from = "Azul <noreply@voeazul.com.br>",
  ) => {
    META.m9 = { from, subject: "Sua reserva está confirmada" };
    BODY.m9 = corpo;
    db.rows("mail_messages").push({
      id: "msg9",
      user_id: "u1",
      scan_id: "s1",
      provider_message_id: "m9",
      status: "candidate",
      attempts: 0,
    });
    const gmail = async (input: RequestInfo | URL) => {
      const r = await fakeFetch(input);
      if (!String(input).includes("/messages/m9")) return r;
      return Response.json({ ...(await r.json()), internalDate: String(Date.parse(recebido)) });
    };
    confirm();
    await advanceScan(db.client(), scan("processing") as never, Date.now() + 5_000, gmail as never);
    return db.rows("mail_messages")[0];
  };

  it("e-mail das 22h de Brasília vale com o dia de Brasília, não o do dia seguinte", async () => {
    extract.mockResolvedValue({
      ok: true,
      data: { bookings: [{ ...booking, purchased_on: null }], warnings: [] },
      model: "haiku",
      avisos: [],
      chamadas: [],
    });
    await lerUm("2026-10-21T01:00:00Z");
    expect(extract.mock.calls[0][2]).toMatchObject({ receivedOn: "2026-10-20" });
    expect(db.rows("import_candidates")[0].draft).toMatchObject({ purchased_on: "2026-10-20" });
  });

  it("e-mail cortado, sem voo no começo: vai para os não lidos, não some como 'não é passagem'", async () => {
    extract.mockResolvedValue({
      ok: true,
      data: { bookings: [], warnings: [] },
      model: "haiku",
      avisos: [AVISO_EMAIL_CORTADO],
      chamadas: [],
    });
    const cortado = { status: "error", error: AVISO_EMAIL_CORTADO };
    expect(await lerUm("2026-10-20T12:00:00Z")).toMatchObject(cortado);
  });

  it("e-mail cortado com voucher: guarda o voucher e ainda vai para os não lidos", async () => {
    extract.mockResolvedValue({
      ok: true,
      data: { bookings: [], warnings: [] },
      model: "haiku",
      avisos: [AVISO_EMAIL_CORTADO],
      chamadas: [],
    });
    const corpo = `${BODY.m5}<p>Seu voo foi alterado.</p><p>Valor: R$ 200,00</p><p>N&ordm; do voucher: 100000000000000001</p>`;
    expect(
      await lerUm("2026-10-20T12:00:00Z", corpo, "Azul <noreply@voeazul-news.com.br>"),
    ).toMatchObject({ status: "error" });
    expect(db.rows("import_candidates")).toMatchObject([{ draft: { voucher: {} } }]);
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
  it("com a fila antiga andando, e-mail novo entra nela", async () => {
    account();
    db.rows("mail_scans").push({
      ...scan("processing"),
      kind: "sync",
      created_at: "2026-11-01T00:00:00Z",
    });
    await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    expect(db.rows("mail_scans")).toHaveLength(1);
    expect(db.rows("mail_scans")[0].status).toBe("filtering");
    const m5 = db.rows("mail_messages").find((m) => m.provider_message_id === "m5");
    expect(m5).toMatchObject({ scan_id: "s1", status: "listed" });
    // A busca completa espera a confirmação do custo: nela não entra nada sozinho.
    db.rows("mail_scans")[0].kind = "full";
    db.rows("mail_accounts")[0].last_sync_at = null;
    db.set("mail_messages", []);
    await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    expect(db.rows("mail_messages")).toEqual([]);
  });

  /** Entre a leitura do estado e a gravação, alguém mexe na varredura. */
  const mexendo = (patch: Record<string, unknown>) =>
    (async (input: RequestInfo | URL) => {
      if (String(input).includes("/history")) Object.assign(db.rows("mail_scans")[0], patch);
      return fakeFetch(input);
    }) as typeof fetch;
  const filaAntiga = () =>
    db.rows("mail_scans").push({
      ...scan("processing"),
      kind: "sync",
      created_at: "2026-11-01T00:00:00Z",
    });
  const doM5 = () => db.rows("mail_messages").find((m) => m.provider_message_id === "m5");

  it.each(["cancelled", "review"])(
    "a varredura virou %s no meio: ela fica como está e o e-mail novo ganha outra",
    async (status) => {
      account();
      filaAntiga();
      await syncAccounts(db.client(), now, Date.now() + 5_000, mexendo({ status }));
      const [antiga, nova] = db.rows("mail_scans");
      expect(antiga.status).toBe(status);
      expect(nova).toMatchObject({ kind: "sync", status: "filtering" });
      expect(doM5()?.scan_id).toBe(nova.id);
    },
  );

  it("a pessoa pediu a busca completa no meio: a listagem dela não é pulada", async () => {
    account();
    filaAntiga();
    const f = mexendo({ status: "listing", kind: "full" });
    await syncAccounts(db.client(), now, Date.now() + 5_000, f);
    expect(db.rows("mail_scans")).toHaveLength(1);
    expect(db.rows("mail_scans")[0]).toMatchObject({ status: "listing", kind: "full" });
  });

  describe("leituras que pararam no meio (785 e-mails em produção, 24/12)", () => {
    const parada = (o: Record<string, unknown>, ...ids: string[]) => {
      const id = `velha-${db.rows("mail_scans").length}`;
      db.rows("mail_scans").push({
        ...scan("error"),
        id,
        kind: "sync",
        created_at: "2026-11-01T00:00:00Z",
        updated_at: "2026-11-01T00:00:00Z",
        ...o,
      });
      for (const m of ids)
        db.rows("mail_messages").push({
          id: `linha-${m}`,
          user_id: "u1",
          scan_id: id,
          provider_message_id: m,
          status: "listed",
          attempts: 0,
        });
      return id;
    };
    const semNovos = (async (input: RequestInfo | URL) =>
      String(input).includes("/history")
        ? Response.json({ history: [], historyId: "200" })
        : fakeFetch(input)) as typeof fetch;
    const sincronizar = () => syncAccounts(db.client(), now, Date.now() + 5_000, semNovos);
    const scanDe = (m: string) =>
      db.rows("mail_messages").find((x) => x.provider_message_id === m)?.scan_id;

    it("os e-mails que não foram lidos voltam para a fila, numa leitura nova", async () => {
      account();
      const a = parada({}, "m5", "m4");
      const b = parada({ status: "review" }, "m6");
      db.rows("mail_messages").at(-1)!.status = "candidate";
      expect(await sincronizar()).toEqual({ synced: 1, found: 3 });
      const nova = db.rows("mail_scans").at(-1)!;
      expect([a, b]).not.toContain(nova.id);
      expect(nova).toMatchObject({ kind: "sync", status: "filtering" });
      expect(["m5", "m4", "m6"].map(scanDe)).toEqual([nova.id, nova.id, nova.id]);
      // O que já tinha sido lido fica onde estava.
      expect(scanDe("m1")).toBeUndefined();
      await advanceRunningScans(db.client(), Date.now() + 5_000, semNovos);
      expect(["m5", "m4", "m6"].map(statusOf)).toEqual(["extracted", "skipped", "extracted"]);
    });

    it("com uma leitura andando, entram nela", async () => {
      account();
      parada({}, "m5");
      const atual = parada({ status: "processing", created_at: "2026-11-09T00:00:00Z" });
      await sincronizar();
      expect(scanDe("m5")).toBe(atual);
      expect(db.rows("mail_scans").find((s) => s.id === atual)?.status).toBe("filtering");
    });

    it("não retoma: busca cancelada, busca completa, leitura que parou há menos de 3 horas", async () => {
      account();
      parada({ status: "cancelled" }, "m2");
      parada({ kind: "full" }, "m3");
      parada({ updated_at: "2026-11-10T10:00:00.000Z" }, "m4");
      expect(await sincronizar()).toEqual({ synced: 1, found: 0 });
      expect(db.rows("mail_scans")).toHaveLength(3);
      // E as que não são retomadas não escondem a que é.
      const velha = parada({}, "m5");
      db.rows("mail_accounts")[0].last_sync_at = null;
      expect(await sincronizar()).toEqual({ synced: 1, found: 1 });
      expect(scanDe("m5")).not.toBe(velha);
    });

    it("chave recusada ou sem crédito: o e-mail volta para a fila em vez de virar erro", async () => {
      account();
      parada({}, "m5");
      await sincronizar();
      extract.mockResolvedValue({
        ok: false,
        error: "Sua chave da Anthropic foi recusada. Atualize em Integrações.",
        chamadas: [],
      });
      await advanceRunningScans(db.client(), Date.now() + 5_000, semNovos);
      expect(db.rows("mail_scans").at(-1)?.status).toBe("error");
      expect(db.rows("mail_messages").at(-1)).toMatchObject({ status: "candidate", attempts: 0 });

      // Antes de 3 horas, espera. Depois, é retomado e lido.
      const parou = db.rows("mail_scans").at(-1)!;
      parou.updated_at = "2026-11-10T11:00:00.000Z";
      db.rows("mail_accounts")[0].last_sync_at = null;
      expect(await sincronizar()).toEqual({ synced: 1, found: 0 });
      parou.updated_at = "2026-11-10T08:00:00.000Z";
      db.rows("mail_accounts")[0].last_sync_at = null;
      expect(await sincronizar()).toEqual({ synced: 1, found: 1 });
      extract.mockResolvedValue({
        ok: true,
        data: { bookings: [], warnings: [] },
        avisos: [],
        chamadas: [],
      });
      await advanceRunningScans(db.client(), Date.now() + 5_000, semNovos);
      expect(statusOf("m5")).toBe("not_booking");
    });

    it("cancelar enquanto a IA responde 'chave recusada' continua cancelado", async () => {
      account();
      const id = parada({ status: "processing" }, "m5");
      db.rows("mail_messages").at(-1)!.status = "candidate";
      const linha = db.rows("mail_scans").find((s) => s.id === id)!;
      extract.mockImplementation(async () => {
        linha.status = "cancelled";
        return { ok: false, error: "Sua chave da Anthropic foi recusada.", chamadas: [] };
      });
      await advanceRunningScans(db.client(), Date.now() + 5_000, semNovos);
      expect(linha.status).toBe("cancelled");
    });

    it("e-mail cuja leitura caiu no meio não fica preso quando a leitura fecha", async () => {
      account();
      const id = parada({ status: "filtering" }, "m5");
      const m = db.rows("mail_messages").at(-1)!;
      Object.assign(m, { status: "processing", attempts: 1, updated_at: new Date().toISOString() });
      await advanceRunningScans(db.client(), Date.now() + 5_000, semNovos);
      expect(db.rows("mail_scans").find((s) => s.id === id)?.status).toBe("processing");
      // Numa leitura que já fechou, a retomada leva junto.
      db.rows("mail_scans").find((s) => s.id === id)!.status = "review";
      db.rows("mail_scans").find((s) => s.id === id)!.updated_at = "2026-11-01T00:00:00Z";
      expect(await sincronizar()).toEqual({ synced: 1, found: 1 });
      expect(scanDe("m5")).not.toBe(id);
    });

    it("a busca completa nova leva o que ficou na fila de qualquer leitura parada", async () => {
      account();
      parada({ status: "error", kind: "full" }, "m5");
      parada({ status: "cancelled" }, "m6");
      await startScan(db.client(), "u1");
      const nova = db.rows("mail_scans").at(-1)!;
      expect(nova.status).toBe("listing");
      expect(["m5", "m6"].map(scanDe)).toEqual([nova.id, nova.id]);
    });

    it("a leitura automática que vira busca completa também leva; a já confirmada, não", async () => {
      account();
      parada({ status: "cancelled" }, "m5");
      const atual = parada({ status: "processing", created_at: "2026-11-09T00:00:00Z" });
      await startScan(db.client(), "u1");
      expect(db.rows("mail_scans").at(-1)).toMatchObject({ kind: "full", status: "listing" });
      expect(scanDe("m5")).toBe(atual);
      // Confirmada e lendo: nada entra sem o custo passar pela pessoa.
      db.rows("mail_scans").at(-1)!.status = "processing";
      const m6 = db.rows("mail_messages").at(-1)!;
      m6.scan_id = "velha-0";
      await startScan(db.client(), "u1");
      expect(m6.scan_id).toBe("velha-0");
    });

    it("virou busca completa no meio de um lote: espera a confirmação, não vai para a IA", async () => {
      account();
      const id = parada({ status: "filtering" }, "m5");
      const linha = db.rows("mail_scans").find((s) => s.id === id)!;
      const vira = (async (input: RequestInfo | URL) => {
        if (String(input).includes("format=metadata")) linha.kind = "full";
        return semNovos(input);
      }) as typeof fetch;
      await advanceRunningScans(db.client(), Date.now() + 5_000, vira);
      expect(linha.status).toBe("filtering");
      await advanceRunningScans(db.client(), Date.now() + 5_000, vira);
      expect(linha.status).toBe("awaiting_confirmation");
      expect(extract).not.toHaveBeenCalled();
    });
  });

  it("histórico vencido: guarda o marcador novo, para não refazer a busca de 30 dias sempre", async () => {
    account({ history_id: "old" });
    await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    expect(db.rows("mail_accounts")[0].history_id).toBe("900");
  });

  const account = (o: Record<string, unknown> = {}) =>
    db.rows("mail_accounts").push({
      user_id: "u1",
      status: "active",
      auto_sync: true,
      history_id: "100",
      last_sync_at: null,
      conferida_em: "2026-11-10T09:00:00.000Z",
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

  it("leitura que deu certo grava a hora; a que falhou só anda o relógio das tentativas", async () => {
    account();
    await syncAccounts(db.client(), now, Date.now() + 5_000, fakeFetch as never);
    const conta = db.rows("mail_accounts")[0];
    expect(conta.last_sync_ok_at).toBe(now);
    const depois = "2026-11-10T13:00:00.000Z";
    const fora = vi.fn(async (u: RequestInfo | URL) =>
      String(u).includes("/token") ? fakeFetch(u) : new Response("", { status: 403 }),
    );
    await syncAccounts(db.client(), depois, Date.now() + 5_000, fora as never);
    expect(conta).toMatchObject({ last_sync_at: depois, last_sync_ok_at: now });
  });

  it("conferência da noite: o e-mail que o histórico não trouxe entra na fila", async () => {
    account({ conferida_em: "2026-11-09T09:00:00.000Z" });
    await syncAccounts(db.client(), now, Date.now() + 60_000, fakeFetch as never);
    const ids = db.rows("mail_messages").map((m) => m.provider_message_id);
    expect(ids.sort()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    expect(db.rows("mail_accounts")[0].conferida_em).toBe(now);
  });

  it("conferência da noite: solta o e-mail recente preso numa busca completa parada", async () => {
    account({ conferida_em: "2026-11-09T09:00:00.000Z" });
    for (const [scan_id, status, id] of [
      ["cheia-erro", "error", "m4"],
      ["cheia-cancelada", "cancelled", "m3"],
      ["cheia-cancelada", "cancelled", "antigo"],
      ["automatica-cancelada", "cancelled", "m2"],
    ]) {
      if (!db.rows("mail_scans").some((s) => s.id === scan_id))
        db.rows("mail_scans").push({
          ...scan("filtering"),
          id: scan_id,
          kind: scan_id === "automatica-cancelada" ? "sync" : "full",
          status,
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-11-01T00:00:00Z",
        });
      db.rows("mail_messages").push({
        id: `linha-${id}`,
        user_id: "u1",
        scan_id,
        provider_message_id: id,
        status: "listed",
      });
    }
    await syncAccounts(db.client(), now, Date.now() + 60_000, fakeFetch as never);
    const nova = db.rows("mail_scans").at(-1)!;
    const onde = (id: string) =>
      db.rows("mail_messages").find((m) => m.provider_message_id === id)?.scan_id;
    expect([onde("m4"), onde("m3"), onde("antigo")]).toEqual([nova.id, nova.id, "cheia-cancelada"]);
    expect(onde("m2")).toBe(nova.id);
    expect(nova.status).toBe("filtering");
  });

  it("busca completa que falhou depois da conferência: relê já, uma vez só", async () => {
    account();
    db.rows("mail_scans").push({
      ...scan("filtering"),
      id: "cheia",
      kind: "full",
      status: "error",
      created_at: "2026-11-10T10:00:00.000Z",
      updated_at: "2026-11-10T10:30:00.000Z",
    });
    await syncAccounts(db.client(), now, Date.now() + 60_000, fakeFetch as never);
    const conta = db.rows("mail_accounts")[0];
    expect(conta.conferida_em).toBe(now);
    for (const s of db.rows("mail_scans")) if (s.id !== "cheia") s.status = "review";
    await syncAccounts(
      db.client(),
      "2026-11-10T13:00:00.000Z",
      Date.now() + 60_000,
      fakeFetch as never,
    );
    expect(conta).toMatchObject({ last_sync_ok_at: "2026-11-10T13:00:00.000Z", conferida_em: now });
  });

  it("conferência sem tempo na rodada: a leitura de sempre segue, e ela fica para a próxima", async () => {
    account({ conferida_em: "2026-11-09T09:00:00.000Z" });
    const r = await syncAccounts(db.client(), now, Date.now() + 4_000, fakeFetch as never);
    expect(r).toEqual({ synced: 1, found: 1 });
    expect(db.rows("mail_accounts")[0].conferida_em).toBe("2026-11-09T09:00:00.000Z");
  });

  it("conferência que falha não para a leitura de sempre, e tenta de novo depois", async () => {
    account({ conferida_em: "2026-11-09T09:00:00.000Z" });
    const semLista = vi.fn(async (u: RequestInfo | URL) =>
      new URL(String(u)).pathname.endsWith("/messages")
        ? new Response("", { status: 500 })
        : fakeFetch(u),
    );
    await syncAccounts(db.client(), now, Date.now() + 60_000, semLista as never);
    expect(db.rows("mail_accounts")[0]).toMatchObject({
      last_sync_ok_at: now,
      conferida_em: "2026-11-09T09:00:00.000Z",
    });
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

  /** Tudo do Gmail falha (o login no Google continua respondendo). */
  const foraDoAr = (async (input: RequestInfo | URL) =>
    String(input).startsWith("https://oauth2")
      ? fakeFetch(input)
      : new Response("", { status: 500 })) as typeof fetch;

  it("Gmail fora do ar: nada é descartado nem conta tentativa, e a falha vai para o registro", async () => {
    fila("m1", "m4");
    for (let i = 0; i < 5; i++)
      await advanceRunningScans(db.client(), Date.now() + 5_000, foraDoAr);
    expect(["m1", "m4"].map(statusOf)).toEqual(["listed", "listed"]);
    expect(db.rows("mail_messages").map((m) => m.attempts)).toEqual([0, 0]);
    expect(registrarFalha).toHaveBeenCalledWith("agendador:gmail-busca", expect.any(Error));
  });

  it("um e-mail que falha sempre: os outros são filtrados já, e na 3ª rodada ele sai da fila", async () => {
    fila("ruim", "m1");
    const f = menos("ruim", () => new Response("", { status: 500 }));
    const rodada = () => advanceRunningScans(db.client(), Date.now() + 5_000, f);
    await rodada();
    expect(["ruim", "m1"].map(statusOf)).toEqual(["listed", "candidate"]);
    await rodada();
    expect(statusOf("ruim")).toBe("listed");
    await rodada();
    expect(["ruim", "m1"].map(statusOf)).toEqual(["error", "extracted"]);
  });

  it("limite do Gmail (429): espera a próxima rodada, sem culpar o e-mail", async () => {
    fila("m1");
    const f = menos("m1", () => new Response("", { status: 429 }));
    await expect(filtrar(f)).rejects.toThrow("Gmail respondeu 429");
    expect(db.rows("mail_messages")[0]).toMatchObject({ status: "listed", attempts: 0 });
  });

  it("limite do Gmail (403): a falha guarda o motivo do Google, sem o texto da resposta", async () => {
    fila("m1");
    const corpo = {
      error: { message: "Cota de pessoa@example.com", errors: [{ reason: "rateLimitExceeded" }] },
    };
    const f = menos("m1", () => Response.json(corpo, { status: 403 }));
    await expect(filtrar(f)).rejects.toThrow(/^Gmail respondeu 403 \(rateLimitExceeded\)$/);
    expect(db.rows("mail_messages")[0]).toMatchObject({ status: "listed", attempts: 0 });
    // Motivo fora do formato (frase, e-mail): fica de fora.
    corpo.error.errors[0].reason = "Cota de pessoa@example.com";
    await expect(filtrar(f)).rejects.toThrow(/^Gmail respondeu 403$/);
  });

  it("login do Google fora do ar: a fila espera; acesso revogado: a leitura para com o motivo", async () => {
    fila("m1");
    const login = (status: number, error: string) =>
      (async () => Response.json({ error }, { status })) as unknown as typeof fetch;
    await expect(filtrar(login(503, "backend_error"))).rejects.toThrow();
    expect(db.rows("mail_scans")[0].status).toBe("filtering");
    expect(await filtrar(login(400, "invalid_grant"))).toBe("error");
  });

  it("falha passageira ao abrir o corpo: o e-mail volta para a fila; na 3ª vez, vira erro", async () => {
    fila("m1");
    const f = (async (input: RequestInfo | URL) =>
      String(input).includes("format=full")
        ? new Response("", { status: 500 })
        : fakeFetch(input)) as typeof fetch;
    const rodada = () => advanceRunningScans(db.client(), Date.now() + 5_000, f);
    await rodada();
    expect(statusOf("m1")).toBe("candidate");
    await rodada();
    await rodada();
    expect(statusOf("m1")).toBe("error");
    expect(extract).not.toHaveBeenCalled();
  });

  it("apagado no Gmail antes de abrir o corpo: sai da fila, não vira 'não consegui ler'", async () => {
    fila("m1");
    const f = (async (input: RequestInfo | URL) =>
      String(input).includes("format=full")
        ? new Response("", { status: 404 })
        : fakeFetch(input)) as typeof fetch;
    expect(await filtrar(f)).toBe("review");
    expect(statusOf("m1")).toBe("skipped");
  });

  it("limite do Gmail ao abrir o corpo: não conta tentativa do e-mail", async () => {
    fila("m1");
    const f = (async (input: RequestInfo | URL) =>
      String(input).includes("format=full")
        ? new Response("", { status: 429 })
        : fakeFetch(input)) as typeof fetch;
    for (let i = 0; i < 4; i++) await advanceRunningScans(db.client(), Date.now() + 5_000, f);
    expect(db.rows("mail_messages")[0]).toMatchObject({ status: "candidate", attempts: 0 });
  });

  it("e-mail que entra enquanto a leitura termina não fica para trás", async () => {
    fila("m1");
    extract.mockImplementationOnce(async () => {
      fila("m5"); // chegou no meio da leitura do m1
      db.rows("mail_scans")[0].status = "processing";
      return { ok: true, data: { bookings: [], warnings: [] }, avisos: [], chamadas: [] };
    });
    expect(await filtrar(fakeFetch as never)).toBe("review");
    expect(statusOf("m5")).toBe("extracted");
  });

  it("Cancelar durante a listagem não é desfeito", async () => {
    const f = (async (input: RequestInfo | URL) => {
      if (/\/messages\?/.test(String(input))) db.rows("mail_scans")[0].status = "cancelled";
      return fakeFetch(input);
    }) as typeof fetch;
    const st = await advanceScan(db.client(), scan("listing") as never, Date.now() + 5_000, f);
    expect(st).toBe("cancelled");
    expect(db.rows("mail_scans")[0].status).toBe("cancelled");
  });

  it("e-mail que entra bem na hora de fechar a leitura reabre a fila", async () => {
    fila("m4");
    // O sync grava o e-mail novo logo antes de a etapa virar "review".
    const linhas = db.rows("mail_scans");
    let entrou = false;
    linhas[0] = new Proxy(linhas[0], {
      set(alvo, campo, valor) {
        if (campo === "status" && valor === "review" && !entrou) {
          entrou = true;
          db.rows("mail_messages").push({
            id: "linha-m5",
            user_id: "u1",
            scan_id: "s1",
            provider_message_id: "m5",
            status: "listed",
            attempts: 0,
          });
        }
        return Reflect.set(alvo, campo, valor);
      },
    });
    expect(await filtrar(fakeFetch as never)).toBe("review");
    expect(statusOf("m5")).toBe("extracted");
  });

  it("tela e agendador no mesmo lote: e-mail que o outro já leu não volta para a fila", async () => {
    fila("m1");
    const f = menos("m1", () => {
      db.rows("mail_messages")[0].status = "extracted"; // o outro foi mais rápido
      return Response.json({ id: "m1", payload: { headers: [] } });
    });
    await filtrar(f);
    expect(statusOf("m1")).toBe("extracted");
  });

  it("mudança e cancelamento são lidos antes dos outros", async () => {
    META.mud = { from: "Gol <noreply@voegol.com.br>", subject: "Seu voo foi alterado" };
    BODY.mud = BODY.m6;
    fila("m1", "mud", "m5");
    await filtrar(fakeFetch as never);
    const assuntos = extract.mock.calls.map((c) => c[1].email.assunto);
    expect(assuntos[0]).toBe("Seu voo foi alterado");
    expect(assuntos).toHaveLength(3);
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
