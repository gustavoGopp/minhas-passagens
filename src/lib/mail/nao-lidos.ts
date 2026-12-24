import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { exigir } from "@/lib/supabase/exigir";

export interface EmailNaoLido {
  id: string;
  messageId: string;
  /** Só o domínio de quem mandou: o app não guarda o endereço nem o assunto. */
  remetente: string | null;
  recebidoEm: string | null;
}

/** Os 50 mais novos e quantos são ao todo. */
export interface NaoLidosDoGmail {
  emails: EmailNaoLido[];
  total: number;
}

/**
 * E-mails que o app desistiu de ler (falha ao abrir, ou a IA não respondeu direito). Pode
 * haver uma passagem ali, e a leitura não volta neles sozinha: a pessoa precisa saber.
 */
export async function emailsNaoLidos(userId: string): Promise<NaoLidosDoGmail> {
  const supabase = await createSupabaseServerClient();
  const lido = await supabase
    .from("mail_messages")
    .select("id, provider_message_id, sender_domain, received_at", { count: "exact" })
    .eq("user_id", userId)
    .eq("status", "error")
    .order("received_at", { ascending: false, nullsFirst: false })
    .limit(50);
  const data = exigir(lido, "Falha ao ler os e-mails sem leitura") ?? [];
  const emails = data.map((m) => ({
    id: m.id as string,
    messageId: m.provider_message_id as string,
    remetente: (m.sender_domain as string | null) || null,
    recebidoEm: m.received_at as string | null,
  }));
  return { emails, total: lido.count ?? emails.length };
}
