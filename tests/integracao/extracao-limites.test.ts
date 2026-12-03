// Limites da leitura com IA (P25): no máximo 3 tentativas por e-mail e teto
// diário de 30 leituras (leitura automática e envio de print, PDF ou texto). A
// busca completa que o dono confirma vendo o custo fica fora do teto. Tudo
// contra o Supabase local, com a extração e o Gmail falsos.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ExtractResult } from "@/lib/extract/extract";
import type { Extraction } from "@/lib/extract/schema";
import { admin, entrarComo, instalarRedeFalsa, json, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});
vi.mock("@/lib/auth/current-user", async () => {
  const { usuarioDaSessao } = await import("./apoio");
  return {
    getCurrentUser: async () => usuarioDaSessao(),
    getOptionalUser: async () => usuarioDaSessao(),
  };
});

// Extração falsa. "trava": nunca responde (a função da Vercel morreu no meio).
// "espera": só responde depois de `estado.liberar()` (duas leituras ficam em andamento juntas).
const estado = vi.hoisted(() => {
  const e = {
    modo: "responde" as "responde" | "trava" | "espera",
    liberar: () => {},
    porta: Promise.resolve(),
    fecharPorta() {
      e.porta = new Promise<void>((r) => (e.liberar = r));
    },
  };
  return e;
});
const { extrair } = vi.hoisted(() => ({
  extrair: vi.fn(
    async (
      _chave: string,
      input: { kind: string; text?: string; email?: { corpo: string } },
      _opcoes?: object,
    ) => {
      if (estado.modo === "trava") return new Promise<never>(() => {});
      if (estado.modo === "espera") await estado.porta;
      const locator = /LIMITE[0-9]+/.exec(input.email?.corpo ?? input.text ?? "")?.[0] ?? "";
      const data: Extraction = { bookings: locator ? [reserva(locator)] : [], warnings: [] };
      const r: ExtractResult = {
        ok: true,
        data,
        model: "modelo-falso",
        avisos: [],
        chamadas: [
          {
            modelo: "modelo-falso",
            reforco: false,
            resultado: "ok",
            motivoParada: "end_turn",
            tokensEntrada: 4000,
            tokensSaida: 500,
            tokensCacheLeitura: 0,
            tokensCacheEscrita: 0,
          },
        ],
      };
      return r;
    },
  ),
}));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: extrair,
}));

const { saveGmailConnection } = await import("@/lib/mail/accounts");
const { saveIntegration } = await import("@/lib/integrations/repo");
const { advanceScan, latestScan } = await import("@/lib/mail/scan");
const { iniciarBusca, confirmarBusca } = await import("@/lib/mail/importacao");
const { extractAction } = await import("@/app/(app)/app/passagens/actions");
const { TETO_DIARIO_EXTRACOES, MAX_TENTATIVAS_POR_EMAIL } = await import("@/lib/extract/limites");
const { limparConsumoAntigo, reservarLeitura } = await import("@/lib/extract/consumo");

function reserva(locator: string): Extraction["bookings"][number] {
  return {
    locator,
    airline_code: "AD",
    seller: "Site da companhia",
    channel: "airline",
    total_amount: 300,
    currency: "BRL",
    miles: null,
    taxes_amount: null,
    purchased_on: null,
    status: "active",
    flights: [
      {
        airline_code: "AD",
        flight_number: "AD 4512",
        origin_iata: "SDU",
        destination_iata: "CGH",
        departure_local: "2027-03-10T07:00",
        arrival_local: "2027-03-10T08:05",
        passenger: null,
      },
    ],
  };
}

/** Gmail falso: todo e-mail "msg-LIMITEn" é uma confirmação com localizador LIMITEn. */
function gmailFalso(url: URL) {
  const id = decodeURIComponent(url.pathname.split("/").pop() ?? "");
  const locator = id.replace("msg-", "");
  const headers = [
    { name: "From", value: "Azul <reservas@voeazul.com.br>" },
    { name: "Subject", value: `Confirmação da reserva ${locator}` },
  ];
  const texto = `Sua compra foi confirmada. Localizador: ${locator}. Voo AD 4512 SDU para CGH. Valor total R$ 300,00. E-mail fictício de teste automático, sem nenhum dado real.`;
  return json({
    id,
    internalDate: String(Date.parse("2026-11-20T12:00:00Z")),
    payload: {
      mimeType: "text/plain",
      headers,
      body: { data: Buffer.from(texto).toString("base64url") },
    },
  });
}

const pessoas: PessoaTeste[] = [];

/**
 * Falha plantada na função de reserva do banco, para as próximas `vezes` chamadas:
 * "sem-vaga" responde nulo (outra leitura ficou com a última vaga); "erro" responde 500.
 */
const reservaFalsa = { modo: null as "sem-vaga" | "erro" | null, vezes: 0 };

beforeAll(() => {
  instalarRedeFalsa({
    "oauth2.googleapis.com": () => json({ access_token: "acesso-ficticio", expires_in: 3600 }),
    "gmail.googleapis.com": gmailFalso,
  });
  const redeFalsa = globalThis.fetch;
  vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (reservaFalsa.modo && reservaFalsa.vezes > 0 && url.includes("/rpc/reservar_leitura")) {
      reservaFalsa.vezes--;
      return reservaFalsa.modo === "erro"
        ? json({ message: "falha plantada pelo teste" }, 500)
        : json(null);
    }
    return redeFalsa(entrada, init);
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function pessoaComGmail(prefixo: string) {
  const p = await novaPessoa(prefixo);
  pessoas.push(p);
  entrarComo(p);
  await saveGmailConnection(p.id, "refresh-ficticio", "caixa-ficticia@example.com", "1000");
  await saveIntegration(p.id, "anthropic", "sk-ant-ficticia-0000", true);
  return p;
}

/** Busca já na etapa de leitura, com e-mails esperando a IA. */
async function buscaComEmails(p: PessoaTeste, kind: "sync" | "full", locators: string[]) {
  const db = admin();
  const { data: scan, error } = await db
    .from("mail_scans")
    .insert({ user_id: p.id, kind, status: "processing" })
    .select("id")
    .single();
  expect(error).toBeNull();
  const { error: e2 } = await db.from("mail_messages").insert(
    locators.map((l) => ({
      user_id: p.id,
      scan_id: scan!.id,
      provider_message_id: `msg-${l}`,
      status: "candidate",
      received_at: "2026-11-20T12:00:00Z",
    })),
  );
  expect(e2).toBeNull();
}

async function avancar(p: PessoaTeste, depoisDe = 0) {
  const clock = () => Date.now() + depoisDe;
  const scan = await latestScan(admin(), p.id);
  return advanceScan(admin(), scan!, clock() + 20_000, fetch, clock);
}

async function mensagens(p: PessoaTeste) {
  const { data } = await admin()
    .from("mail_messages")
    .select("provider_message_id, status, error, attempts")
    .eq("user_id", p.id)
    .order("provider_message_id");
  return data ?? [];
}

async function leiturasDeHoje(p: PessoaTeste, n: number, origem: string) {
  const { error } = await admin()
    .from("extracoes")
    .insert(
      Array.from({ length: n }, () => ({
        user_id: p.id,
        origem,
        modelo: "modelo-falso",
        reforco: false,
        resultado: "ok",
      })),
    );
  expect(error).toBeNull();
}

async function esperarAte(cond: () => Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("tempo esgotado esperando o banco");
}

const MIN = 60_000;

describe("C9 — E-mail com problema não é pago para sempre", () => {
  it("a leitura interrompida é tentada no máximo 3 vezes e depois vira erro", async () => {
    expect(MAX_TENTATIVAS_POR_EMAIL).toBe(3);
    const p = await pessoaComGmail("limite-c9");
    await buscaComEmails(p, "sync", ["LIMITE1"]);
    estado.modo = "trava";
    extrair.mockClear();
    const tentativa = async (n: number) => {
      // Cada rodada do agendador acontece 11 minutos depois da anterior.
      void avancar(p, (n - 1) * 11 * MIN);
      await esperarAte(async () => (await mensagens(p))[0]?.attempts === n);
      // A leitura é reservada no banco antes da chamada (PR 8): a IA é chamada logo
      // depois de a tentativa ser contada, não no mesmo instante.
      await esperarAte(async () => extrair.mock.calls.length === n);
    };
    await tentativa(1);
    await tentativa(2);
    await tentativa(3);
    expect(extrair).toHaveBeenCalledTimes(3);
    // Quarta rodada: não chama a IA de novo; o e-mail vira erro e a busca termina.
    await expect(avancar(p, 33 * MIN)).resolves.toBe("review");
    expect(extrair).toHaveBeenCalledTimes(3);
    const [m] = await mensagens(p);
    expect(m).toMatchObject({ status: "error", attempts: 3 });
    expect(m.error).toMatch(/3 tentativas/);
    estado.modo = "responde";
  });
});

describe("C10 — Teto diário da leitura com IA", () => {
  it("leitura automática: para no teto, mostra o motivo e continua no dia seguinte", async () => {
    expect(TETO_DIARIO_EXTRACOES).toBe(30);
    const p = await pessoaComGmail("limite-c10");
    await leiturasDeHoje(p, 29, "automatica");
    await buscaComEmails(p, "sync", ["LIMITE2", "LIMITE3", "LIMITE4"]);
    extrair.mockClear();

    expect(await avancar(p)).toBe("processing");
    expect(extrair).toHaveBeenCalledTimes(1);
    expect((await mensagens(p)).map((m) => m.status).sort()).toEqual([
      "candidate",
      "candidate",
      "extracted",
    ]);
    const scan = await latestScan(admin(), p.id);
    expect(scan?.last_error).toMatch(/teto/i);
    // A leitura feita foi registrada, com o consumo, e conta no teto.
    const { count } = await admin()
      .from("extracoes")
      .select("id", { count: "exact", head: true })
      .eq("user_id", p.id);
    expect(count).toBe(30);

    // No dia seguinte, continua sem perder nenhum e-mail.
    expect(await avancar(p, 24 * 60 * MIN)).toBe("review");
    expect(extrair).toHaveBeenCalledTimes(3);
    expect((await mensagens(p)).every((m) => m.status === "extracted")).toBe(true);
  });

  it("enviar texto também respeita o teto", async () => {
    const p = await pessoaComGmail("limite-envio");
    await leiturasDeHoje(p, 30, "envio");
    entrarComo(p);
    extrair.mockClear();
    const f = new FormData();
    f.append("text", "Localizador LIMITE9, voo AD 4512 SDU para CGH, R$ 300,00");
    const r = await extractAction({}, f);
    expect(r.error).toMatch(/teto/i);
    expect(extrair).not.toHaveBeenCalled();
  });

  // Achado da revisão limpa: com a leitura automática parada no teto, pedir a busca
  // completa não fazia nada (havia uma busca "ativa"). Agora a parada vira a completa.
  it("com a leitura automática parada no teto, a busca completa pedida pelo dono começa e lê fora do teto", async () => {
    const p = await pessoaComGmail("limite-parada");
    await leiturasDeHoje(p, 30, "automatica");
    await buscaComEmails(p, "sync", ["LIMITE7", "LIMITE8"]);
    extrair.mockClear();
    expect(await avancar(p)).toBe("processing");
    expect(extrair).not.toHaveBeenCalled();
    const parada = await latestScan(admin(), p.id);
    expect(parada?.last_error).toMatch(/teto/i);

    await iniciarBusca(p.id);
    const completa = await latestScan(admin(), p.id);
    expect(completa).toMatchObject({ id: parada!.id, kind: "full", status: "listing" });
    expect(completa?.last_error).toBeNull();

    expect(await avancar(p)).toBe("awaiting_confirmation");
    await confirmarBusca(p.id, true);
    expect(await avancar(p)).toBe("review");
    expect(extrair).toHaveBeenCalledTimes(2);
    expect((await mensagens(p)).every((m) => m.status === "extracted")).toBe(true);
  });

  it("a busca completa confirmada pelo dono não entra no teto", async () => {
    const p = await pessoaComGmail("limite-completa");
    await leiturasDeHoje(p, 30, "automatica");
    await buscaComEmails(p, "full", ["LIMITE5", "LIMITE6"]);
    extrair.mockClear();
    expect(await avancar(p)).toBe("review");
    expect(extrair).toHaveBeenCalledTimes(2);
    const { data } = await admin()
      .from("extracoes")
      .select("origem")
      .eq("user_id", p.id)
      .eq("origem", "varredura");
    expect(data).toHaveLength(2);
  });
});

// PR 8 do plano de 02/12 (B4; issue 62, item 1): o teto era conferido antes da
// chamada e a leitura só era anotada depois. Duas leituras ao mesmo tempo passavam
// juntas do teto, e a chamada cortada pela Vercel não era contada. Agora a leitura é
// reservada no banco antes da chamada.
describe("teto reservado antes da chamada", () => {
  const enviar = (locator: string) => {
    const f = new FormData();
    f.append("text", `Localizador ${locator}, voo AD 4512 SDU para CGH, R$ 300,00`);
    return extractAction({}, f);
  };
  const linhas = async (p: PessoaTeste) => {
    const { data, error } = await admin()
      .from("extracoes")
      .select("origem, resultado, reforco, tokens_entrada")
      .eq("user_id", p.id);
    expect(error).toBeNull();
    return data ?? [];
  };

  it("com 29 leituras usadas, dois envios ao mesmo tempo: só um passa", async () => {
    const p = await pessoaComGmail("reserva-dois");
    await leiturasDeHoje(p, TETO_DIARIO_EXTRACOES - 1, "envio");
    entrarComo(p);
    extrair.mockClear();
    // As duas ficam em andamento ao mesmo tempo: a IA só responde depois da espera.
    estado.modo = "espera";
    estado.fecharPorta();
    const juntas = Promise.all([enviar("LIMITE20"), enviar("LIMITE21")]);
    await esperarAte(async () => extrair.mock.calls.length >= 1);
    await new Promise((r) => setTimeout(r, 500));
    estado.liberar();
    const [a, b] = await juntas;
    estado.modo = "responde";
    expect([a, b].filter((r) => /teto/i.test(r.error ?? ""))).toHaveLength(1);
    expect([a, b].filter((r) => r.drafts?.length === 1)).toHaveLength(1);
    expect(extrair).toHaveBeenCalledTimes(1);
    expect(await linhas(p)).toHaveLength(TETO_DIARIO_EXTRACOES);
  });

  it("chamada interrompida continua contada no teto", async () => {
    const p = await pessoaComGmail("reserva-cortada");
    await leiturasDeHoje(p, TETO_DIARIO_EXTRACOES - 1, "envio");
    entrarComo(p);
    extrair.mockClear();
    estado.modo = "trava";
    // A função "morre" no meio: a chamada nunca responde.
    void enviar("LIMITE22");
    await esperarAte(async () => extrair.mock.calls.length === 1);
    estado.modo = "responde";

    const reservadas = (await linhas(p)).filter((l) => l.resultado === "reservada");
    expect(reservadas).toEqual([
      { origem: "envio", resultado: "reservada", reforco: false, tokens_entrada: 0 },
    ]);
    // A reserva conta: o envio seguinte bate no teto e não chama a IA.
    extrair.mockClear();
    expect((await enviar("LIMITE23")).error).toMatch(/teto/i);
    expect(extrair).not.toHaveBeenCalled();
  });

  it("10 reservas ao mesmo tempo com 5 vagas: exatamente 5 passam", async () => {
    const p = await pessoaComGmail("reserva-dez");
    await leiturasDeHoje(p, TETO_DIARIO_EXTRACOES - 5, "automatica");
    const r = await Promise.all(
      Array.from({ length: 10 }, () => reservarLeitura(p.id, "automatica", Date.now(), admin())),
    );
    expect(r.filter((id) => id !== null)).toHaveLength(5);
    expect(await linhas(p)).toHaveLength(TETO_DIARIO_EXTRACOES);
  });

  it("só o servidor reserva: a pessoa logada não executa a função do banco", async () => {
    const p = await pessoaComGmail("reserva-pessoa");
    const r = await p.cliente.rpc("reservar_leitura", {
      p_user: p.id,
      p_origem: "envio",
      p_modelo: "modelo-falso",
      p_contam: ["automatica", "envio"],
      p_inicio: "2026-01-01T00:00:00Z",
    });
    expect(r.error?.message).toMatch(/permission denied/);
    expect(await linhas(p)).toHaveLength(0);
  });

  // Observações da revisão em sessão limpa do PR 137.
  it("busca do Gmail sem vaga na hora da reserva: o e-mail volta para a fila sem gastar tentativa", async () => {
    const p = await pessoaComGmail("reserva-sem-vaga");
    await buscaComEmails(p, "sync", ["LIMITE26"]);
    extrair.mockClear();
    // Outra leitura fica com a última vaga entre a conferência e a reserva, uma vez.
    reservaFalsa.modo = "sem-vaga";
    reservaFalsa.vezes = 1;
    expect(await avancar(p)).toBe("review");
    reservaFalsa.modo = null;
    // Na volta seguinte o e-mail é lido, e só uma tentativa foi contada.
    expect(extrair).toHaveBeenCalledTimes(1);
    expect(await mensagens(p)).toMatchObject([{ status: "extracted", attempts: 1 }]);
  });

  it("busca do Gmail com o banco falhando na reserva: a rodada para e o e-mail não gasta tentativa", async () => {
    const p = await pessoaComGmail("reserva-erro");
    await buscaComEmails(p, "sync", ["LIMITE27"]);
    extrair.mockClear();
    reservaFalsa.modo = "erro";
    reservaFalsa.vezes = 1;
    await expect(avancar(p)).rejects.toThrow(/extracoes/);
    reservaFalsa.modo = null;
    expect(extrair).not.toHaveBeenCalled();
    expect(await mensagens(p)).toMatchObject([{ status: "candidate", attempts: 0, error: null }]);
    // Na rodada seguinte, com o banco de volta, o e-mail é lido normalmente.
    expect(await avancar(p)).toBe("review");
    expect(await mensagens(p)).toMatchObject([{ status: "extracted", attempts: 1 }]);
  });

  it("leitura que termina troca a reserva pelo consumo real, sem linha a mais", async () => {
    const p = await pessoaComGmail("reserva-ok");
    entrarComo(p);
    const r = await enviar("LIMITE24");
    expect(r.drafts).toHaveLength(1);
    expect(await linhas(p)).toEqual([
      { origem: "envio", resultado: "ok", reforco: false, tokens_entrada: 4000 },
    ]);
  });

  it("busca completa (fora do teto): a chamada interrompida também fica registrada", async () => {
    const p = await pessoaComGmail("reserva-completa");
    await buscaComEmails(p, "full", ["LIMITE25"]);
    extrair.mockClear();
    estado.modo = "trava";
    void avancar(p);
    await esperarAte(async () => extrair.mock.calls.length === 1);
    estado.modo = "responde";
    expect(await linhas(p)).toEqual([
      { origem: "varredura", resultado: "reservada", reforco: false, tokens_entrada: 0 },
    ]);
  });
});

describe("envio de print, PDF ou texto", () => {
  it("grava o consumo com a origem envio e não paga reforço por texto sem passagem", async () => {
    const p = await pessoaComGmail("limite-envio-ok");
    entrarComo(p);
    extrair.mockClear();
    const f = new FormData();
    f.append("text", "Texto colado sem nenhuma passagem, só para conferir o comportamento.");
    const r = await extractAction({}, f);
    expect(r.error).toMatch(/Não encontrei passagens/);
    expect(extrair).toHaveBeenCalledTimes(1);
    expect(extrair.mock.calls[0][2]).toEqual({ allowEmpty: true });
    const { data } = await admin().from("extracoes").select("origem").eq("user_id", p.id);
    expect(data).toEqual([{ origem: "envio" }]);
  });
});

describe("limpeza do consumo", () => {
  it("linhas com mais de 400 dias saem na rotina diária; as recentes ficam", async () => {
    const p = await pessoaComGmail("limite-limpeza");
    const antiga = new Date(Date.now() - 401 * 86_400_000).toISOString();
    const base = { user_id: p.id, origem: "envio", modelo: "modelo-falso", resultado: "ok" };
    const { error } = await admin()
      .from("extracoes")
      .insert([
        { ...base, criado_em: antiga },
        { ...base, criado_em: new Date().toISOString() },
      ]);
    expect(error).toBeNull();
    expect(await limparConsumoAntigo(new Date().toISOString(), admin())).toBeGreaterThanOrEqual(1);
    const { data } = await admin().from("extracoes").select("criado_em").eq("user_id", p.id);
    expect(data).toHaveLength(1);
  });
});
