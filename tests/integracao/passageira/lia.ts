// Lia, a passageira inventada: revive nos testes os dias que já deram errado de verdade.
// Ela tem uma caixa de e-mail de mentira e um celular (Telegram) de mentira; o relógio anda e
// o agendador roda como em produção, contra o Supabase local. O repositório é público: conte o
// erro, mas invente datas de voo, vendedores, códigos e valores.
//
// Fora do alcance: as datas que o próprio banco grava (created_at, updated_at) são as de verdade,
// não as da história. Regra que depende delas (retomar leitura parada, por exemplo) pede outro teste.
//
// Dia novo: um arquivo com a data e o que houve, nesta pasta, com o que Lia deveria ver
// (e não como o app faz por dentro), visto falhar no código da época.
import { vi } from "vitest";
import type { Extraction } from "@/lib/extract/schema";
import { ambiente } from "../../banco/apoio";
import { admin, instalarRedeFalsa, json, novaPessoa, rede, type PessoaTeste } from "../apoio";

const CELULAR = 5151;
/** De quanto em quanto tempo o agendador passa na história: o intervalo da leitura do Gmail. */
const PASSO_MS = 30 * 60_000;

export interface Email {
  id: string;
  de: string;
  assunto: string;
  corpo: string;
  /** Hora de Brasília em que chegou: "2026-12-22T09:10". */
  chegou: string;
  /** Hora em que foi apagado de vez, se foi: daí em diante o Gmail responde 404. */
  apagado?: string;
  /** O que a IA de mentira acha neste e-mail. */
  lida?: Reserva;
}
type Reserva = Extraction["bookings"][number];

interface Dia {
  /** Hora de Brasília em que a história começa. */
  comeca: string;
  emails: Email[];
  /** Entre estas horas o Gmail recusa pedidos com 403: todos, ou só os de abrir o conteúdo. */
  gmailRecusa?: { de: string; ate: string; oQue: "tudo" | "conteudo" }[];
  /** Entre estas horas o banco não responde a ninguém: nem ao app, nem ao vigia. */
  bancoFora?: { de: string; ate: string };
}

const instante = (hora: string) => Date.parse(`${hora}:00-03:00`);

/** E-mails da história em curso, para a IA de mentira achar a resposta certa. */
let doDia: Email[] = [];

/**
 * No lugar de `extractBookings`: nenhuma chamada à Anthropic. Devolve o que o e-mail da
 * história diz que há nele. Não mede a leitura da IA; isso é do gabarito da extração.
 */
export async function iaDeMentira(_chave: string, entrada: { email?: { corpo: string } }) {
  const lidas = doDia.filter((e) => e.lida && entrada.email?.corpo.includes(e.corpo));
  const data: Extraction = { bookings: lidas.map((e) => e.lida!), warnings: [] };
  return { ok: true as const, data, model: "modelo-falso", avisos: [], chamadas: [] };
}

/** O Gmail no instante do relógio: só mostra o que já chegou e ainda não foi apagado. */
function gmailDeMentira({ emails, gmailRecusa: recusas = [] }: Dia) {
  // O marcador do histórico é a própria hora; o histórico conta o que chegou, mesmo já apagado.
  return (url: URL) => {
    const agora = Date.now();
    const chegou = (e: Email) => instante(e.chegou) <= agora;
    const existe = (e: Email) => chegou(e) && !(e.apagado && instante(e.apagado) <= agora);
    const inteiro = url.searchParams.get("format") === "full";
    const recusado = recusas.some(
      (r) => agora >= instante(r.de) && agora < instante(r.ate) && (r.oQue === "tudo" || inteiro),
    );
    if (recusado)
      return json({ error: { code: 403, errors: [{ reason: "rateLimitExceeded" }] } }, 403);
    const caminho = url.pathname.replace("/gmail/v1/users/me", "");
    if (caminho === "/profile")
      return json({ emailAddress: "lia@example.com", historyId: String(agora) });
    if (caminho === "/messages")
      return json({ messages: emails.filter(existe).map(({ id }) => ({ id })) });
    if (caminho === "/history") {
      const desde = Number(url.searchParams.get("startHistoryId"));
      const novos = emails.filter((e) => chegou(e) && instante(e.chegou) > desde);
      return json({
        history: novos.map(({ id }) => ({ messagesAdded: [{ message: { id } }] })),
        historyId: String(agora),
      });
    }
    const e = emails.find((m) => `/messages/${m.id}` === caminho);
    if (!e || !existe(e)) return json({ error: { code: 404 } }, 404);
    const headers = [
      { name: "From", value: e.de },
      { name: "Subject", value: e.assunto },
      // As companhias põem o cabeçalho de lista em tudo, até em mudança de voo.
      { name: "List-Unsubscribe", value: "<mailto:sair@example.com>" },
    ];
    const body = { data: Buffer.from(e.corpo).toString("base64url") };
    return json({
      id: e.id,
      internalDate: String(instante(e.chegou)),
      payload: { headers, mimeType: "text/plain", ...(inteiro ? { body } : {}) },
    });
  };
}

/** Põe a queda do banco na frente da rede de mentira: o Supabase local para de responder. */
function derrubarOBanco(fora: (agora: number) => boolean) {
  const rede = globalThis.fetch;
  const banco = new URL(ambiente.apiUrl).host;
  vi.stubGlobal("fetch", async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    // 540 é o que o Supabase responde pelo projeto pausado.
    if (url.host === banco && fora(Date.now())) return json({ message: "Project paused" }, 540);
    return rede(entrada, init);
  });
}

/** Um e-mail de companhia ou agência com um voo, e o que a IA de mentira lê nele. */
export function emailComVoo(c: {
  id: string;
  de: string;
  assunto: string;
  chegou: string;
  voo: { origem: string; destino: string; partida: string };
  /** O que muda em relação a uma compra da Azul no site dela. */
  reserva?: Partial<Reserva>;
}): Email {
  const { origem, destino, partida } = c.voo;
  const lida: Reserva = {
    locator: null,
    airline_code: "AD",
    seller: "Azul",
    channel: "airline",
    total_amount: null,
    currency: "BRL",
    miles: null,
    taxes_amount: null,
    purchased_on: null,
    status: "active",
    flights: [
      {
        airline_code: "AD",
        flight_number: null,
        origin_iata: origem,
        destination_iata: destino,
        departure_local: partida,
        arrival_local: null,
        passenger: null,
      },
    ],
    ...c.reserva,
  };
  const corpo = [
    `${c.assunto}. Mensagem ${c.id}, inventada para teste.`,
    `Localizador: ${lida.locator ?? "a confirmar"}`,
    `Voo AD 4000 de ${origem} para ${destino}, ${partida}.`,
  ].join("\n");
  return { id: c.id, de: c.de, assunto: c.assunto, corpo, chegou: c.chegou, lida };
}

/** Prepara o dia: relógio na hora em que ele começa, Gmail ligado com a leitura automática e Telegram. */
export async function comecarODia(dia: Dia) {
  const { saveGmailConnection } = await import("@/lib/mail/accounts");
  const { saveSecretWith } = await import("@/lib/integrations/repo");
  const { runTick } = await import("@/lib/jobs/tick");

  const pessoa: PessoaTeste = await novaPessoa("lia");
  doDia = dia.emails;
  // Só a data é de mentira: os prazos de rede continuam no relógio de verdade.
  vi.useFakeTimers({ toFake: ["Date"], now: instante(dia.comeca) });
  instalarRedeFalsa({
    "oauth2.googleapis.com": () => json({ access_token: "acesso-ficticio", expires_in: 3600 }),
    "gmail.googleapis.com": gmailDeMentira(dia),
    "api.telegram.org": () => json({ ok: true, result: { message_id: 1 } }),
    "api.resend.com": () => json({ id: "email-ficticio" }),
  });
  const fora = (agora: number) =>
    !!dia.bancoFora && agora >= instante(dia.bancoFora.de) && agora < instante(dia.bancoFora.ate);
  if (dia.bancoFora) derrubarOBanco(fora);
  const db = admin();
  const certo = async (r: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await r;
    if (error) throw new Error(error.message);
  };
  const acabou = async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await db.auth.admin.deleteUser(pessoa.id);
  };
  try {
    await saveGmailConnection(
      pessoa.id,
      "acesso-longo-ficticio",
      "lia@example.com",
      String(Date.now()),
    );
    await saveSecretWith(db, pessoa.id, "anthropic", "sk-ant-ficticia-0000", "0000");
    await certo(db.from("mail_accounts").update({ auto_sync: true }).eq("user_id", pessoa.id));
    await certo(db.from("profiles").update({ notify_telegram: true }).eq("id", pessoa.id));
    await certo(db.from("telegram_links").insert({ user_id: pessoa.id, chat_id: CELULAR }));
  } catch (e) {
    // Conta que sobra ligada atrapalharia a próxima história.
    await acabou();
    throw e;
  }

  // O registro é do app inteiro: só contam as falhas da leitura que não estavam lá antes.
  const falhasDaLeitura = async () => {
    const { data, error } = await db
      .from("registro_falhas")
      .select("id, mensagem")
      .in("origem", ["agendador:gmail-busca", "agendador:gmail-sincronizacao"]);
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const antes = new Set((await falhasDaLeitura()).map((f) => f.id));

  const linhas = async (tabela: string) => {
    const { data, error } = await db.from(tabela).select("*").eq("user_id", pessoa.id);
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  };
  return {
    /** Passagem que ela já tinha cadastrado, com um voo. Partida na hora de Brasília. */
    async jaTinha(passagem: object, voo: { origem: string; destino: string; partida: string }) {
      const { data, error } = await db
        .from("bookings")
        .insert({ user_id: pessoa.id, airline: "AD", ...passagem })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      await certo(
        db.from("flights").insert({
          booking_id: data.id,
          user_id: pessoa.id,
          airline: "AD",
          origin: voo.origem,
          destination: voo.destino,
          departs_at: new Date(instante(voo.partida)).toISOString(),
        }),
      );
    },
    /** O tempo passa até `hora`, com o agendador rodando de 30 em 30 minutos. */
    async viverAte(hora: string) {
      while (Date.now() < instante(hora)) {
        vi.setSystemTime(Math.min(Date.now() + PASSO_MS, instante(hora)));
        const ciclo = runTick({ now: new Date().toISOString(), recordTick: false });
        // Com o banco fora o ciclo falha, e o próximo tenta de novo. Fora dessa hora, é defeito.
        await (fora(Date.now()) ? ciclo.catch(() => undefined) : ciclo);
      }
    },
    /** O vigia diário passa agora, como a Vercel o chama. Só ele escreve para o e-mail do dono. */
    async vigiaPassa() {
      const { GET } = await import("@/app/api/jobs/watchdog/route");
      const pedido = new Request("http://127.0.0.1/api/jobs/watchdog", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      const { status } = await GET(pedido as Parameters<typeof GET>[0]);
      return status;
    },
    /** Assuntos dos e-mails que o vigia mandou, e para quem. */
    alertasPorEmail: () =>
      rede
        .para("api.resend.com")
        .map((c) => JSON.parse(c.corpo) as { to: string[]; subject: string })
        .map((e) => `${e.to.join()}: ${e.subject}`),
    /** Mora no Rio e vai a São Paulo toda semana: um monitor para cada sentido. */
    async temRotina() {
      const { PONTE_AEREA } = await import("@/lib/prices/rule");
      await certo(
        db.from("profiles").update({ home_city: "Rio de Janeiro", uf: "RJ" }).eq("id", pessoa.id),
      );
      for (const sentido of [PONTE_AEREA.rioSp, PONTE_AEREA.spRio])
        await certo(
          db.from("price_monitors").insert({
            user_id: pessoa.id,
            kind: "weekly",
            origin: sentido.origin,
            destination: sentido.destination,
            rule: sentido.rule,
            target_cents: 25000,
            // Os preços não entram na história: nenhuma checagem até lá.
            next_check_at: "2099-01-01T00:00:00Z",
          }),
        );
    },
    /** Ela toca em "Não viajo": o que o botão grava (a ação em si é de nao-viajo.test.ts). */
    async naoViaja(de: string, para: string, dia: string) {
      await certo(db.from("trechos_sem_viagem").insert({ user_id: pessoa.id, de, para, dia }));
    },
    /** Códigos das passagens que esperam por ela em Importar. */
    emImportar: async () =>
      (await linhas("import_candidates"))
        .filter((c) => c.status === "pending")
        .map((c) => (c.draft as { locator: string }).locator)
        .sort(),
    /** E-mails que o app ainda não olhou, ou olhou e não conseguiu ler. */
    emailsSemResposta: async () =>
      (await linhas("mail_messages"))
        .filter((m) => ["listed", "candidate", "processing", "error"].includes(String(m.status)))
        .map((m) => [m.provider_message_id, m.status]),
    /** Falhas da leitura do Gmail que ficaram registradas para o dono. */
    falhasDaLeitura: async () =>
      (await falhasDaLeitura()).filter((f) => !antes.has(f.id)).map((f) => String(f.mensagem)),
    /** Mensagens que chegaram no celular dela, menos as de feriado. */
    noCelular: () =>
      rede
        .para("api.telegram.org")
        .map((c) => JSON.parse(c.corpo) as { chat_id: number; text: string })
        .filter((m) => m.chat_id === CELULAR)
        .map((m) => m.text)
        .filter((texto) => !texto.startsWith("Feriadão")),
    acabou,
  };
}
