import "server-only";
import { exigir } from "@/lib/supabase/exigir";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lerLinhaDoMonitor, MONITOR_COLS } from "@/lib/prices/linha";
import { colunasDoMonitor, deleteMonitor, mudouABusca, type MonitorRow } from "@/lib/prices/repo";
import type { MonitorInput } from "@/lib/prices/schema";

/** A busca de outra pessoa: `para` sempre preenchido. */
export type BuscaDePessoa = MonitorRow & { para: string };

export const dePessoa = (m: MonitorRow | null): m is BuscaDePessoa => m !== null && m.para !== null;

/** As buscas para outras pessoas, da mais antiga para a mais nova. */
export async function listarBuscas(userId: string): Promise<BuscaDePessoa[]> {
  const supabase = await createSupabaseServerClient();
  const lidas = await supabase
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", userId)
    .not("para", "is", null)
    .order("created_at")
    .order("id");
  return (exigir(lidas, "Falha ao ler as buscas das pessoas") ?? [])
    .map(lerLinhaDoMonitor)
    .filter(dePessoa);
}

/** Grava a ida e a volta juntas: ou entram as duas, ou nenhuma. Checam no próximo ciclo. */
export async function criarBuscas(
  userId: string,
  para: string,
  trechos: MonitorInput[],
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const agora = Date.now();
  const linhas = trechos.map((t, i) => ({
    ...colunasDoMonitor(userId, t),
    para,
    next_check_at: new Date(agora).toISOString(),
    // Gravadas juntas, teriam a mesma hora, e a volta poderia aparecer antes da ida.
    created_at: new Date(agora + i).toISOString(),
  }));
  exigir(await supabase.from("price_monitors").insert(linhas), "Falha ao criar a busca");
}

/**
 * Muda uma busca, que checa no próximo ciclo. Só com outro teto, continua a mesma. Com outra
 * pessoa, rota, dias ou conexão, vira uma busca nova no lugar da antiga: os preços, os avisos
 * já dados e os da fila eram da outra. Devolve o id que ficou.
 */
export async function mudarBusca(
  userId: string,
  antes: BuscaDePessoa,
  p: { para: string; trecho: MonitorInput },
): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const colunas = {
    ...colunasDoMonitor(userId, p.trecho),
    para: p.para,
    next_check_at: new Date().toISOString(),
  };
  const mesma =
    antes.para === p.para &&
    antes.allow_connections === p.trecho.allow_connections &&
    !mudouABusca(antes, p.trecho);
  if (mesma) {
    exigir(
      await supabase
        .from("price_monitors")
        .update(colunas)
        .eq("user_id", userId)
        .eq("id", antes.id)
        .not("para", "is", null),
      "Falha ao mudar a busca",
    );
    return antes.id;
  }
  const nova = exigir(
    await supabase
      .from("price_monitors")
      // A hora de criação dá a ordem na aba: a nova fica onde a antiga estava.
      .insert({ ...colunas, created_at: antes.created_at })
      .select("id")
      .single(),
    "Falha ao mudar a busca",
  );
  await deleteMonitor(userId, antes.id);
  return nova!.id;
}

/** "Já comprei" e o caminho de volta. Só mexe em busca de outra pessoa. */
export async function marcarComprada(userId: string, id: string, comprada: boolean): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const agora = new Date().toISOString();
  exigir(
    await supabase
      .from("price_monitors")
      .update({
        active: !comprada,
        comprada_em: comprada ? agora : null,
        next_check_at: comprada ? null : agora,
        // De volta, o preço de antes já não é o de agora.
        ...(comprada ? {} : { last_checked_at: null }),
      })
      .eq("user_id", userId)
      .eq("id", id)
      .not("para", "is", null),
    "Falha ao marcar a passagem",
  );
}
