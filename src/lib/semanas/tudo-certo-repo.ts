import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { COLUNAS_DO_CANDIDATO, passagensDe } from "@/lib/mail/candidatos";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { exigir } from "@/lib/supabase/exigir";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import type { TripAlert } from "@/lib/trips/rules";
import type { Semana } from "./semanas";
import { fraseDoInicio, type EntradaDaFrase, type FraseDoInicio } from "./tudo-certo";
import { achadosNoEmail, lidoAte, problemasDasViagens } from "./tudo-certo-dados";

/** E-mail que não abriu há mais tempo do que isto não pede mais conferência aqui. */
const DIAS_DOS_NAO_LIDOS = 30;

const contaSchema = z.object({
  status: z.string(),
  auto_sync: z.boolean(),
  last_sync_ok_at: z.string().nullable(),
});

async function gmailDe(client: SupabaseClient, userId: string): Promise<EntradaDaFrase["gmail"]> {
  const [conta, fila] = await Promise.all([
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
  ]);
  const lida = exigir(conta, "Falha ao ler a conexão do Gmail");
  const [parado] = exigir(fila, "Falha ao ler a fila de e-mails") ?? [];
  if (!lida) return { estado: "sem-gmail", lidoAte: null };
  const c = contaSchema.parse(lida);
  if (c.status !== "active") return { estado: "desconectado", lidoAte: null };
  // Sem a leitura automática, o app só sabe o que a pessoa cadastra ou importa.
  if (!c.auto_sync) return { estado: "sem-gmail", lidoAte: null };
  return {
    estado: "ligado",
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

/** A frase do Início, com o que o banco diz do Gmail e do que espera em Importar. */
export async function fraseDaPessoa(
  client: SupabaseClient,
  p: {
    userId: string;
    semanas: Semana[];
    /** De `alertasDaPessoa`. */
    alerts: TripAlert[];
    mudancas: MudancaDeVoo[];
    bookings: BookingRow[];
    flights: FlightRow[];
    now: string;
    timeZone: string;
  },
): Promise<FraseDoInicio> {
  const [gmail, naoLidos, pendentes] = await Promise.all([
    gmailDe(client, p.userId),
    naoLidosDe(client, p.userId, p.now),
    client
      .from("import_candidates")
      .select(COLUNAS_DO_CANDIDATO)
      .eq("user_id", p.userId)
      .eq("status", "pending"),
  ]);
  const achados = exigir(pendentes, "Falha ao ler as passagens encontradas") ?? [];
  return fraseDoInicio({
    semanas: p.semanas,
    problemas: problemasDasViagens(p),
    achados: achadosNoEmail(passagensDe(achados)),
    gmail,
    naoLidos,
    now: p.now,
    timeZone: p.timeZone,
  });
}
