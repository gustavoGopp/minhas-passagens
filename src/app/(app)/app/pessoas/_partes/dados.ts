import "server-only";
import { linhaDaBusca, type LinhaDaBusca } from "@/lib/pessoas/busca";
import type { BuscaDePessoa } from "@/lib/pessoas/repo";
import { precosDasChecagens, type CheckRow } from "@/lib/prices/repo";
import { ultimoPreco } from "@/lib/prices/ultimo-preco";

export interface BuscaNaTela {
  id: string;
  para: string;
  linha: LinhaDaBusca;
}

/** A linha de cada busca, com o voo mais barato da última checagem que deu certo. */
export async function buscasNaTela(
  userId: string,
  e: { buscas: BuscaDePessoa[]; checks: CheckRow[]; hoje: string },
): Promise<BuscaNaTela[]> {
  const now = new Date().toISOString();
  return Promise.all(
    e.buscas.map(async (b) => {
      // Sem checagem depois da última mudança, o preço guardado é de outra busca.
      const vistas = b.last_checked_at ? e.checks : [];
      const checagens = vistas.filter((c) => c.monitor_id === b.id && !c.error).slice(0, 1);
      const precos = await precosDasChecagens(
        userId,
        checagens.map((c) => c.id),
      );
      const { maisBarato } = ultimoPreco({ checagens, precos, origin: b.origin, now });
      const preco = maisBarato && {
        cents: maisBarato.price_cents,
        data: maisBarato.flight_date,
        hora: maisBarato.departs_local.slice(11, 16),
        companhia: maisBarato.airline,
      };
      return { id: b.id, para: b.para, linha: linhaDaBusca({ busca: b, preco, hoje: e.hoje }) };
    }),
  );
}
