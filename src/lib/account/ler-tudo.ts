import type { SupabaseClient } from "@supabase/supabase-js";

/** O Supabase devolve no máximo 1.000 linhas por leitura, sem dizer que cortou. */
const POR_LEITURA = 1000;
/** Uma linha por pessoa: a chave é a própria pessoa, e não há coluna `id`. */
const UMA_POR_PESSOA = new Set(["mail_accounts", "calendar_feeds", "telegram_links"]);

/** Todas as linhas da pessoa numa tabela, lidas em partes e na ordem da chave. */
export async function lerTudo(
  client: SupabaseClient,
  tabela: string,
  colunas: string,
  userId: string,
): Promise<unknown[]> {
  const linhas: unknown[] = [];
  for (;;) {
    const { data, error } = await client
      .from(tabela)
      .select(colunas)
      .eq("user_id", userId)
      .order(UMA_POR_PESSOA.has(tabela) ? "user_id" : "id")
      .range(linhas.length, linhas.length + POR_LEITURA - 1);
    if (error) throw new Error(`Falha ao exportar ${tabela}: ${error.message}`);
    linhas.push(...(data ?? []));
    if ((data ?? []).length < POR_LEITURA) return linhas;
  }
}
