import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import type { NotifyEvent } from "@/lib/notify/events";
import { quandoAvisarDaNova } from "@/lib/notify/quando";
import { avisosDeCompra } from "@/lib/protecao/avisos";
import {
  comprasDoGmail,
  prazoParaDesistir,
  textoDoPrazo,
  type Compra,
  type EmailDaPassagem,
} from "@/lib/protecao/desistencia";
import { rotinaDaPessoa } from "@/lib/protecao/repo";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { listTrips, ultimasMudancas } from "@/lib/trips/repo";
import { airlineName } from "@/lib/trips/airlines";
import { COLUNAS_DO_CANDIDATO, passagensDe, type Achado } from "./candidatos";
import { decideCandidates } from "./dedupe";
import { doisBilhetes } from "./dois-bilhetes";
import {
  eventoDaMudanca,
  mudancasDeVoo,
  novasParaAvisar,
  type EmailImportado,
  type MudancaDeVoo,
} from "./mudancas";
import { syncFoundEvent } from "./sincronizacao";

type Viagens = { bookings: BookingRow[]; flights: FlightRow[] };

/** O que a pessoa ainda não conferiu na importação do Gmail. */
async function pendentes(client: SupabaseClient, userId: string): Promise<Achado[]> {
  const { data, error } = await client
    .from("import_candidates")
    .select(COLUNAS_DO_CANDIDATO)
    .eq("user_id", userId)
    .eq("status", "pending");
  if (error) throw new Error(`import_candidates: ${error.message}`);
  return passagensDe(data ?? []);
}

/**
 * Os e-mails já resolvidos de cada passagem. Numa compra com vários, só o mais novo fica
 * "imported"; os outros são "dismissed" com a passagem, e o primeiro deles é que tem a
 * hora da compra.
 */
async function jaImportados(
  client: SupabaseClient,
  userId: string,
): Promise<(EmailImportado & EmailDaPassagem & { importado: boolean })[]> {
  const { data, error } = await client
    .from("import_candidates")
    .select("id, status, booking_id, received_at, draft, mail_messages(class)")
    .eq("user_id", userId)
    .in("status", ["imported", "dismissed"])
    .not("booking_id", "is", null)
    .not("received_at", "is", null)
    .order("received_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`import_candidates: ${error.message}`);
  const linha = new Map((data ?? []).map((c) => [String(c.id), c]));
  return passagensDe(data ?? []).map((c) => ({
    id: c.id,
    bookingId: String(linha.get(c.id)?.booking_id ?? ""),
    importado: linha.get(c.id)?.status === "imported",
    receivedAt: c.receivedAt,
    classe: c.classe,
    compradaEm: c.draft.purchased_on,
    rotas: c.draft.legs.map((l) => `${l.origin} → ${l.destination}`),
  }));
}

/** A mesma decisão da tela de importar, com todos os e-mails pendentes de uma vez. */
async function decidir(
  client: SupabaseClient,
  userId: string,
  candidates: Achado[],
  viagens: Viagens,
  now: string,
) {
  const [alteradaEm, resolvidos] = await Promise.all([
    ultimasMudancas(userId, client),
    jaImportados(client, userId),
  ]);
  const decisions = decideCandidates({ candidates, ...viagens, alteradaEm });
  const compras = comprasDoGmail({
    decisions,
    candidates,
    importados: resolvidos,
    ...viagens,
  }).filter((c) => prazoParaDesistir(c, now));
  const dois = doisBilhetes({ decisions, candidates, ...viagens, now });
  return {
    decisions,
    compras,
    mudancas: [
      ...mudancasDeVoo({
        decisions,
        candidates,
        ...viagens,
        alteradaEm,
        // Para um aviso mais velho não voltar atrás, só conta o que a pessoa importou.
        importados: resolvidos.filter((r) => r.importado),
        now,
      }),
      ...dois.map((m) => comPrazo(m, compras, now)),
      ...(await comprasAConferir(client, userId, compras, viagens, now)),
    ],
  };
}

/** Dois bilhetes para o mesmo voo: se um deles ainda dá para desistir, diz até quando. */
function comPrazo(m: MudancaDeVoo, compras: Compra[], now: string): MudancaDeVoo {
  const partidas = (c: Compra) =>
    c.draft.legs.map((l) => `${l.origin} ${l.destination} ${l.departure_local.slice(0, 16)}`);
  const doAviso = new Set(
    compras.filter((c) => c.emails.some((id) => m.emails.includes(id))).flatMap(partidas),
  );
  // A outra compra do mesmo voo pode já estar no app, sem e-mail por conferir.
  const ultima = compras
    .filter((c) => partidas(c).some((p) => doAviso.has(p)))
    .sort((a, b) => Date.parse(b.recebidoEm) - Date.parse(a.recebidoEm))[0];
  const prazo = ultima && prazoParaDesistir(ultima, now);
  if (!prazo) return m;
  const qual = ultima.draft.seller.trim() || airlineName(ultima.draft.airline);
  return {
    ...m,
    fecho:
      `${m.fecho ?? ""} Sobre a última compra (${qual}): ${textoDoPrazo(prazo, ultima.draft)}`.trim(),
    expira: prazo.ate,
  };
}

/** Só lê a rotina, as marcas e os feriados quando há compra no prazo de desistir. */
async function comprasAConferir(
  client: SupabaseClient,
  userId: string,
  compras: Compra[],
  viagens: Viagens,
  now: string,
): Promise<MudancaDeVoo[]> {
  if (!compras.length) return [];
  // Um defeito aqui não pode calar o aviso de voo cancelado.
  try {
    return avisosDeCompra({
      compras,
      ...viagens,
      ...(await rotinaDaPessoa(client, userId, now)),
      now,
    });
  } catch (e) {
    await registrarFalha("gmail:compra-a-conferir", e);
    return [];
  }
}

/** Há e-mail de compra importado nas últimas 24 horas? */
async function importouAgora(client: SupabaseClient, userId: string, now: string) {
  const { data, error } = await client
    .from("import_candidates")
    .select("id")
    .eq("user_id", userId)
    .in("status", ["imported", "dismissed"])
    .not("booking_id", "is", null)
    .gte("received_at", desde(1, now))
    .limit(1);
  if (error) throw new Error(`import_candidates: ${error.message}`);
  return Boolean(data?.length);
}

/** As compras em que ainda dá para desistir sem custo, para a tela da passagem. */
export async function comprasNoPrazo(
  client: SupabaseClient,
  userId: string,
  now: string,
): Promise<Compra[]> {
  if (!(await importouAgora(client, userId, now))) return [];
  const [candidates, viagens] = await Promise.all([
    pendentes(client, userId),
    listTrips(userId, client),
  ]);
  const { compras } = await decidir(client, userId, candidates, viagens, now);
  return compras;
}

/** Até quando dá para desistir de cada passagem sem custo, em palavras. */
export async function prazosPorPassagem(
  client: SupabaseClient,
  userId: string,
  now: string,
): Promise<Map<string, string>> {
  const compras = await comprasNoPrazo(client, userId, now);
  return new Map(
    compras.flatMap((c): [string, string][] => {
      const prazo = prazoParaDesistir(c, now);
      return c.bookingId && prazo ? [[c.bookingId, textoDoPrazo(prazo, c.draft)]] : [];
    }),
  );
}

/** Voos que um e-mail pendente diz que mudaram, e bilhetes em dobro, para "Precisa de você". */
export async function mudancasPendentes(
  client: SupabaseClient,
  userId: string,
  viagens: Viagens,
  now: string,
): Promise<MudancaDeVoo[]> {
  const candidates = await pendentes(client, userId);
  if (!candidates.length && !(await importouAgora(client, userId, now))) return [];
  const { mudancas } = await decidir(client, userId, candidates, viagens, now);
  return mudancas.filter((m) => !m.calada);
}

const desde = (dias: number, now: string) =>
  new Date(Date.parse(now) - dias * 86_400_000).toISOString();

/** Os achados novos, com quando avisar de cada um pela data do voo. */
function novasComQuando(
  candidates: Achado[],
  { decisions, mudancas }: Pick<Awaited<ReturnType<typeof decidir>>, "decisions" | "mudancas">,
  now: string,
) {
  const novas = new Set(novasParaAvisar(decisions, mudancas));
  return candidates
    .filter((c) => novas.has(c.id))
    .map(({ id, criadoEm, draft }) => ({
      id,
      criadoEm: Date.parse(criadoEm),
      quando: quandoAvisarDaNova(
        draft.legs.map((l) => l.departure_local),
        now,
      ),
    }));
}

/** Quantas passagens do Gmail, com voo pela frente, esperam a pessoa conferir. */
export async function novasPorConferir(
  client: SupabaseClient,
  userId: string,
  now: string,
): Promise<number> {
  const candidates = await pendentes(client, userId);
  if (!candidates.length) return 0;
  const viagens = await listTrips(userId, client);
  const decidido = await decidir(client, userId, candidates, viagens, now);
  return novasComQuando(candidates, decidido, now).filter((n) => n.quando !== "app").length;
}

/**
 * Avisos do que a leitura automática achou nos últimos 2 dias, por pessoa: um por voo que
 * mudou, foi cancelado ou tem dois bilhetes, e um "Passagens novas no Gmail" por leitura
 * terminada, só com voo a até 7 dias (os outros vão no resumo de domingo). A mudança não espera a leitura terminar: com a fila no teto do dia, isso
 * levaria dias.
 */
export async function avisosDoGmail(
  admin: SupabaseClient,
  now: string,
): Promise<Map<string, NotifyEvent[]>> {
  const inicio = desde(2, now);
  const [contas, leituras] = await Promise.all([
    admin.from("mail_accounts").select("user_id"),
    admin
      .from("mail_scans")
      .select("id, user_id, created_at")
      .eq("kind", "sync")
      .eq("status", "review")
      .gte("finished_at", inicio)
      .limit(50),
  ]);
  for (const r of [contas, leituras])
    if (r.error) throw new Error(`Falha ao ler os achados do Gmail: ${r.error.message}`);
  const pessoas = new Set((contas.data ?? []).map((c) => String(c.user_id)));
  const avisos = new Map<string, NotifyEvent[]>();
  for (const userId of pessoas) {
    // Falha de uma pessoa não tira o aviso das outras.
    try {
      const candidates = await pendentes(admin, userId);
      const recentes = candidates.some((c) => Date.parse(c.criadoEm) >= Date.parse(inicio));
      if (!recentes && !(await importouAgora(admin, userId, now))) continue;
      const viagens = await listTrips(userId, admin);
      const decidido = await decidir(admin, userId, candidates, viagens, now);
      const criadoEm = new Map(candidates.map((c) => [c.id, Date.parse(c.criadoEm)]));
      const depoisDe = (id: string, quando: string) =>
        (criadoEm.get(id) ?? 0) >= Date.parse(quando);
      const novas = novasComQuando(candidates, decidido, now).filter((n) => n.quando === "hora");
      const daPessoa = (leituras.data ?? []).filter((l) => String(l.user_id) === userId);
      avisos.set(userId, [
        ...decidido.mudancas
          // A compra já importada não tem e-mail por conferir; o prazo dela é de 24 horas.
          .filter((m) => !m.calada && (m.expira || m.emails.some((id) => depoisDe(id, inicio))))
          .map(eventoDaMudanca),
        ...daPessoa.flatMap((l) => {
          const n = novas.filter((x) => x.criadoEm >= Date.parse(String(l.created_at))).length;
          return n ? [syncFoundEvent(String(l.id), n)] : [];
        }),
      ]);
    } catch (e) {
      await registrarFalha("agendador:gmail-avisos", e);
    }
  }
  return avisos;
}
