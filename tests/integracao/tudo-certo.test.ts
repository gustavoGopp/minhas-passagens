// Fluxo: a frase do Início com o banco de verdade. A fila parada e a leitura velha derrubam o
// "Tudo certo", a compra por confirmar aparece, e o resumo de preços sobrevive ao monitor.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rotinaDe, proximasSemanas } from "@/lib/semanas/semanas";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { emptyDraft, emptyLeg } from "@/lib/trips/draft";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));

const { fraseDaPessoa } = await import("@/lib/semanas/tudo-certo-repo");
const { guardarPrecosDoDia } = await import("@/lib/prices/precos-do-dia");

const AGORA = "2027-01-08T12:00:00Z";
let ana: PessoaTeste;
let bia: PessoaTeste;

beforeAll(async () => {
  [ana, bia] = [await novaPessoa("certo-ana"), await novaPessoa("certo-bia")];
});
afterAll(async () => {
  for (const p of [ana, bia]) if (p) await admin().auth.admin.deleteUser(p.id);
});

const semanas = proximasSemanas({
  rotina: rotinaDe(
    [
      { id: "ida", active: true, ...PONTE_AEREA.rioSp },
      { id: "volta", active: true, ...PONTE_AEREA.spRio },
    ],
    "Rio de Janeiro",
  )!,
  bookings: [],
  flights: [],
  precos: [],
  holidays: [],
  now: AGORA,
  timeZone: "America/Sao_Paulo",
  quantas: 4,
});

const frase = async (p: PessoaTeste) =>
  (await fraseDaPessoa(p.cliente, {
    userId: p.id,
    semanas,
    volta: null,
    alerts: [],
    mudancas: [],
    bookings: [],
    flights: [],
    now: AGORA,
    timeZone: "America/Sao_Paulo",
  }))!;

async function gravar(tabela: string, linha: object) {
  const { data, error } = await admin().from(tabela).insert(linha).select().single();
  expect(error).toBeNull();
  return data as { id: string };
}
async function conta(mudar: object) {
  const { error } = await admin().from("mail_accounts").update(mudar).eq("user_id", ana.id);
  expect(error).toBeNull();
}

describe("a frase lê o Gmail da própria pessoa", () => {
  it("sem Gmail, vale o que está no app", async () => {
    expect(await frase(bia)).toMatchObject({ tipo: "falta", prova: "Pelo que está no app." });
  });

  it("leitura em dia, leitura velha e Gmail desconectado", async () => {
    await gravar("mail_accounts", {
      user_id: ana.id,
      email: "caixa@example.com",
      auto_sync: true,
      last_sync_at: AGORA,
      last_sync_ok_at: "2027-01-08T09:10:00Z",
    });
    expect((await frase(ana)).prova).toBe("E-mails lidos hoje às 6h10.");
    await conta({ last_sync_ok_at: "2027-01-07T09:10:00Z" });
    expect((await frase(ana)).tipo).toBe("nao-sei");
    await conta({ last_sync_ok_at: "2027-01-08T09:10:00Z", status: "expired" });
    expect((await frase(ana)).tipo).toBe("desconectado");
    await conta({ status: "active" });
  });

  it("fila parada há mais de 12 horas é dúvida; a da busca completa e a cancelada, não", async () => {
    const naFila = async (scan: object, n: string) => {
      const s = await gravar("mail_scans", { user_id: ana.id, ...scan });
      return gravar("mail_messages", {
        user_id: ana.id,
        scan_id: s.id,
        provider_message_id: n,
        status: "candidate",
        created_at: "2027-01-06T12:00:00Z",
      });
    };
    await naFila({ kind: "full", status: "awaiting_confirmation" }, "m-cheia");
    await naFila({ kind: "sync", status: "cancelled" }, "m-cancelada");
    expect((await frase(ana)).prova).toBe("E-mails lidos hoje às 6h10.");
    const m = await naFila({ kind: "sync", status: "error" }, "m-parada");
    expect((await frase(ana)).tipo).toBe("nao-sei");
    await admin().from("mail_messages").update({ status: "error" }).eq("id", m.id);
  });

  it("e-mail que não abriu e compra que espera confirmação, só para a dona deles", async () => {
    const msg = await gravar("mail_messages", {
      user_id: ana.id,
      provider_message_id: "m-compra",
      status: "extracted",
      class: "confirmation",
    });
    await gravar("import_candidates", {
      user_id: ana.id,
      message_id: msg.id,
      draft: {
        ...emptyDraft(),
        legs: [
          {
            ...emptyLeg("G3"),
            origin: "SDU",
            destination: "CGH",
            departure_local: "2027-01-11T07:00",
          },
        ],
      },
    });
    const daAna = await frase(ana);
    // Sexta às 9h: a volta de hoje ainda dá tempo, e a ida de segunda já está no e-mail.
    expect(daAna.titulo).toBe("Falta a volta de 08/01.");
    expect(daAna.linhas[1]).toBe("Achei a ida de 11/01 no seu e-mail: confira em Importar.");
    expect(daAna.aviso?.texto).toMatch(/1 e-mail/);
    expect(await frase(bia)).toMatchObject({ tipo: "falta", aviso: null });
  });
});

it("resumo de preços: o menor do dia por rota, sem repetir, e fica depois que o monitor sai", async () => {
  const m = await gravar("price_monitors", {
    user_id: ana.id,
    kind: "weekly",
    origin: "SDU",
    destination: "CGH",
    rule: { kind: "weekly", slots: [] },
    target_cents: 25000,
  });
  const visto = (observed_at: string, price_cents: number) => ({
    monitor_id: m.id,
    user_id: ana.id,
    origin: "SDU",
    destination: "CGH",
    flight_date: "2027-03-01",
    departs_local: "2027-03-01T08:00",
    airline: "G3",
    provider: "serpapi",
    price_cents,
    observed_at,
  });
  const resumo = async () =>
    (
      await ana.cliente
        .from("precos_do_dia")
        .select("visto_em, price_cents")
        .eq("user_id", ana.id)
        .order("visto_em")
    ).data;
  const inserir = async (...linhas: object[]) =>
    expect((await admin().from("price_observations").insert(linhas)).error).toBeNull();

  await inserir(
    visto("2027-01-07T12:00:00Z", 31000),
    visto("2027-01-07T20:00:00Z", 29000),
    visto("2027-01-08T02:30:00Z", 30000), // ainda dia 7 em Brasília
    visto("2027-01-08T12:00:00Z", 35000),
  );
  await guardarPrecosDoDia(admin(), AGORA);
  await inserir(visto("2027-01-08T15:00:00Z", 28000), visto("2027-01-08T16:00:00Z", 40000));
  await guardarPrecosDoDia(admin(), AGORA);
  const esperado = [
    { visto_em: "2027-01-07", price_cents: 29000 },
    { visto_em: "2027-01-08", price_cents: 28000 },
  ];
  expect(await resumo()).toEqual(esperado);

  // A pessoa troca a rota do monitor: o preço já visto continua na rota em que foi visto.
  await admin().from("price_monitors").update({ origin: "CGH", destination: "SDU" }).eq("id", m.id);
  await guardarPrecosDoDia(admin(), AGORA);
  expect(await resumo()).toEqual(esperado);

  await admin().from("price_monitors").delete().eq("id", m.id);
  expect(await resumo()).toEqual(esperado);

  const direto = await ana.cliente.rpc("guardar_precos_do_dia", { p_desde: null });
  expect(direto.error).not.toBeNull();
});
