import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { COLUNAS_DO_CANDIDATO, passagensDe } from "@/lib/mail/candidatos";
import { decideCandidates } from "@/lib/mail/dedupe";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { exigir } from "@/lib/supabase/exigir";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { ultimasMudancas } from "@/lib/trips/repo";
import type { TripAlert } from "@/lib/trips/rules";
import type { Semana } from "./semanas";
import { fraseDoInicio, type Achado, type EntradaDaFrase, type FraseDoInicio } from "./tudo-certo";
import { achadosNoEmail, lidoAte, problemasDasViagens } from "./tudo-certo-dados";
import type { VoltaAtrasada } from "./volta-atrasada";

/** E-mail que não abriu há mais tempo do que isto não pede mais conferência aqui. */
const DIAS_DOS_NAO_LIDOS = 30;

const contaSchema = z.object({
  status: z.string(),
  auto_sync: z.boolean(),
  last_sync_ok_at: z.string().nullable(),
});

async function gmailDe(client: SupabaseClient, userId: string): Promise<EntradaDaFrase["gmail"]> {
  const [conta, fila, busca] = await Promise.all([
    client
      .from("mail_accounts")
      .select("status, auto_sync, last_sync_ok_at")
      .eq("user_id", userId)
      .maybeSingle(),
    // A busca completa e a leitura cancelada param por escolha da pessoa: não contam.
    client
      .from("mail_messages")
      .select("created_at, mail_scans!inner(kind, status)")
      .eq("user_id", userId)
      .in("status", ["listed", "candidate", "processing"])
      .eq("mail_scans.kind", "sync")
      .neq("mail_scans.status", "cancelled")
      .order("created_at")
      .limit(1),
    client
      .from("mail_scans")
      .select("status")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  const [ultima] = exigir(busca, "Falha ao ler a busca do Gmail") ?? [];
  const lida = exigir(conta, "Falha ao ler a conexão do Gmail");
  const [parado] = exigir(fila, "Falha ao ler a fila de e-mails") ?? [];
  if (!lida) return { estado: "sem-gmail", lidoAte: null };
  const c = contaSchema.parse(lida);
  if (c.status !== "active") return { estado: "desconectado", lidoAte: null };
  // Sem a leitura automática, o app só sabe o que a pessoa cadastra ou importa.
  if (!c.auto_sync) return { estado: "sem-gmail", lidoAte: null };
  return {
    estado: "ligado",
    espera:
      ultima?.status === "awaiting_confirmation"
        ? "custo"
        : ultima?.status === "error" && parado
          ? "erro"
          : null,
    lidoAte: lidoAte(c.last_sync_ok_at, parado ? String(parado.created_at) : null),
  };
}

async function naoLidosDe(
  client: SupabaseClient,
  userId: string,
  now: string,
): Promise<EntradaDaFrase["naoLidos"]> {
  const desde = new Date(Date.parse(now) - DIAS_DOS_NAO_LIDOS * 86_400_000).toISOString();
  const r = await client
    .from("mail_messages")
    .select("received_at", { count: "exact" })
    .eq("user_id", userId)
    .eq("status", "error")
    .gte("created_at", desde)
    .order("received_at", { ascending: false, nullsFirst: false })
    .limit(1);
  const [ultimo] = exigir(r, "Falha ao ler os e-mails sem leitura") ?? [];
  return {
    total: r.count ?? 0,
    recebidoEm: (ultimo?.received_at as string | null | undefined) ?? null,
  };
}

/** Os trechos comprados que o Gmail trouxe e que esperam a confirmação em Importar. */
export async function achadosDaPessoa(
  client: SupabaseClient,
  userId: string,
  viagens: { bookings: BookingRow[]; flights: FlightRow[] },
): Promise<Achado[]> {
  const pendentes = await client
    .from("import_candidates")
    .select(COLUNAS_DO_CANDIDATO)
    .eq("user_id", userId)
    .eq("status", "pending");
  const candidates = passagensDe(exigir(pendentes, "Falha ao ler as passagens encontradas") ?? []);
  if (!candidates.length) return [];
  const alteradaEm = await ultimasMudancas(userId, client);
  return achadosNoEmail(candidates, decideCandidates({ candidates, ...viagens, alteradaEm }));
}

/** A frase do Início, com o que o banco diz do Gmail e do que espera em Importar. */
export async function fraseDaPessoa(
  client: SupabaseClient,
  p: {
    userId: string;
    semanas: Semana[];
    volta: VoltaAtrasada | null;
    conselhoDe?: EntradaDaFrase["conselhoDe"];
    /** De `alertasDaPessoa`. */
    alerts: TripAlert[];
    mudancas: MudancaDeVoo[];
    bookings: BookingRow[];
    flights: FlightRow[];
    now: string;
    timeZone: string;
  },
): Promise<FraseDoInicio | null> {
  const { bookings, flights } = p;
  const [gmail, naoLidos, achados] = await Promise.all([
    gmailDe(client, p.userId),
    naoLidosDe(client, p.userId, p.now),
    achadosDaPessoa(client, p.userId, { bookings, flights }),
  ]);
  return fraseDoInicio({
    semanas: p.semanas,
    volta: p.volta,
    conselhoDe: p.conselhoDe,
    problemas: problemasDasViagens(p),
    achados,
    gmail,
    naoLidos,
    now: p.now,
    timeZone: p.timeZone,
  });
}
