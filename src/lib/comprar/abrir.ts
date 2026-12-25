import "server-only";
import { registrarFalha } from "@/lib/falhas";
import { getDecryptedKeyWith } from "@/lib/integrations/repo";
import { buscasQueCabem, contarBusca } from "@/lib/prices/cota";
import {
  buscarCompra,
  type OpcaoDeCompra,
  type VooExato,
} from "@/lib/prices/providers/serpapi-compra";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type CompraAberta =
  | { tipo: "achou"; opcao: OpcaoDeCompra }
  /** O Google não mostra onde comprar este voo. */
  | { tipo: "sem-opcao" }
  | { tipo: "sem-chave" }
  /** Acabaram as buscas grátis do mês, ou não deu para saber quantas restam. */
  | { tipo: "sem-busca" }
  | { tipo: "falhou" };

/**
 * Procura, na hora, a página de compra de um voo (regra 11) e o preço de agora (regra 12).
 * Só acha a página: quem compra é a pessoa. Usa a chave de serviço porque a contagem das
 * buscas só o servidor grava; tudo é filtrado por `userId`, que é a pessoa da sessão.
 */
export async function abrirCompra(
  userId: string,
  voo: VooExato,
  now = new Date().toISOString(),
): Promise<CompraAberta> {
  const admin = createSupabaseAdminClient();
  try {
    const key = await getDecryptedKeyWith(admin, userId, "serpapi");
    if (!key) return { tipo: "sem-chave" };
    if ((await buscasQueCabem(admin, userId, key, now)) < 1) return { tipo: "sem-busca" };
    const { origin, destination, date } = voo;
    await contarBusca(admin, userId, { motivo: "abrir", origin, destination, date }, now);
    const opcao = await buscarCompra(voo, key);
    return opcao ? { tipo: "achou", opcao } : { tipo: "sem-opcao" };
  } catch (e) {
    await registrarFalha("comprar:abrir-voo", e);
    return { tipo: "falhou" };
  }
}
