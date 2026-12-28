import "server-only";
import type { HolidayContext } from "@/lib/holidays/context";
import { nearThreshold } from "@/lib/prices/alerts";
import { proximosFeriadoes } from "@/lib/prices/feriadoes";
import type { Comparador } from "@/lib/prices/historico";
import { linhaDoMonitor, type LinhaDoMonitor } from "@/lib/prices/lista";
import type { Opiniao } from "@/lib/prices/opiniao";
import { precosDasChecagens, type CheckRow, type MonitorRow } from "@/lib/prices/repo";
import { expandRule } from "@/lib/prices/rule";
import { ultimoPreco } from "@/lib/prices/ultimo-preco";
import { jaPassou } from "@/lib/prices/vencidos";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { erroDaChecagem } from "../erro-da-checagem";

/** Um monitor com a linha dele na tela. */
export interface MonitorNaTela {
  id: string;
  active: boolean;
  linha: LinhaDoMonitor;
  /** O que o histórico do trecho diz do preço; null quando ele não basta para opinar. */
  opiniao: Opiniao | null;
}

/** Os monitores com a situação e os preços: uma leitura por monitor, das duas últimas checagens. */
export async function monitoresNaTela(input: {
  userId: string;
  monitors: MonitorRow[];
  checks: CheckRow[];
  chaves: Set<string>;
  ctx: Pick<HolidayContext, "holidays" | "today">;
  comparador: Comparador | null;
}): Promise<MonitorNaTela[]> {
  const { holidays, today } = input.ctx;
  const now = new Date().toISOString();
  const proximos = proximosFeriadoes(holidays, today);
  return Promise.all(
    input.monitors.map(async (m) => {
      const doMonitor = input.checks.filter((c) => c.monitor_id === m.id && !c.error);
      const checagens = doMonitor.slice(0, 2);
      const precos = await precosDasChecagens(
        input.userId,
        checagens.map((c) => c.id),
      );
      const { ultima, maisBarato } = ultimoPreco({ checagens, precos, origin: m.origin, now });
      const linha = linhaDoMonitor({
        monitor: { ...m, last_error: erroDaChecagem(m.last_error) },
        temChave: input.chaves.has(m.provider),
        datas: expandRule(m.rule, { today, horizonWeeks: m.horizon_weeks, holidays }).length,
        jaPassou: jaPassou(m.rule, today),
        ultima,
        maisBarato: maisBarato
          ? {
              data: maisBarato.flight_date,
              hora: maisBarato.departs_local.slice(11, 16),
              companhia: maisBarato.airline,
              confirmado: maisBarato.provider === "serpapi",
            }
          : null,
        proximos,
      });
      const opiniao =
        linha.preco != null && maisBarato && input.comparador
          ? input.comparador.opiniao({
              trecho: m,
              data: maisBarato.flight_date,
              cents: maisBarato.price_cents,
              tetoCents: nearThreshold(m),
              confirmado: maisBarato.provider === "serpapi",
              podeComprar:
                maisBarato.observed_at !== undefined &&
                utcToLocal(maisBarato.observed_at, DEFAULT_TZ).slice(0, 10) === today,
            })
          : null;
      // Na lista só entra quem tem opinião; o motivo de não ter fica na tela da busca.
      return { id: m.id, active: m.active, linha, opiniao: opiniao?.nivel ? opiniao : null };
    }),
  );
}
