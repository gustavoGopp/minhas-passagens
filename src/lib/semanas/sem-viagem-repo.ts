import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { exigir } from "@/lib/supabase/exigir";
import type { SemViagem, TrechoDaSemana } from "./sem-viagem";

const TABELA = "trechos_sem_viagem";
const marcaSchema = z.object({
  id: z.string(),
  de: z.string(),
  para: z.string(),
  dia: z.string(),
});

/** As marcas de "Não viajo" da pessoa, com o cliente dela ou com o do servidor. */
export async function lerMarcas(client: SupabaseClient, userId: string): Promise<SemViagem[]> {
  const lidas = await client
    .from(TABELA)
    .select("id, de, para, dia")
    .eq("user_id", userId)
    .order("dia", { ascending: false })
    .limit(1000);
  exigir(lidas, "Falha ao ler as semanas sem viagem");
  return z.array(marcaSchema).parse(lidas.data ?? []);
}

/** Apaga marcas da própria pessoa. */
export async function apagarMarcas(client: SupabaseClient, userId: string, ids: string[]) {
  if (!ids.length) return;
  exigir(
    await client.from(TABELA).delete().eq("user_id", userId).in("id", ids),
    "Falha ao desfazer a semana sem viagem",
  );
}

/** Grava as marcas; a que já existe fica como está. */
export async function gravarMarcas(
  client: SupabaseClient,
  userId: string,
  trechos: TrechoDaSemana[],
) {
  exigir(
    await client.from(TABELA).upsert(
      trechos.map(({ de, para, dia }) => ({ user_id: userId, de, para, dia })),
      { onConflict: "user_id,de,para,dia", ignoreDuplicates: true },
    ),
    "Falha ao marcar a semana sem viagem",
  );
}
