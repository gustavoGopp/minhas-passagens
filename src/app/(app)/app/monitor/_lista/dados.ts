import "server-only";
import type { HolidayContext } from "@/lib/holidays/context";
import { nearThreshold } from "@/lib/prices/alerts";
import { proximosFeriadoes } from "@/lib/prices/feriadoes";
import { normalizeAirline } from "@/lib/prices/filter";
import type { Comparador } from "@/lib/prices/historico";
import { linhaDoMonitor, type LinhaDoMonitor } from "@/lib/prices/lista";
import { diaCurto, tituloDe, type ItemDoPainel, type PrecoDeUmDia } from "@/lib/prices/painel";
import type { Opiniao } from "@/lib/prices/opiniao";
import { precosDasChecagens, type CheckRow, type MonitorRow } from "@/lib/prices/repo";
import { expandRule } from "@/lib/prices/rule";
import { chartSeries } from "@/lib/prices/trend";
import { aindaVaiSair, ultimoPreco, type PrecoVisto } from "@/lib/prices/ultimo-preco";
import { jaPassou } from "@/lib/prices/vencidos";
import { airlineName } from "@/lib/trips/airlines";
import { erroDaChecagem } from "../erro-da-checagem";

/** Um monitor pronto para as duas formas da lista: a de poucos e a de muitos. */
export interface MonitorNaTela extends ItemDoPainel {
  linha: LinhaDoMonitor;
  /** O menor preço de cada checagem, do mais antigo para o mais novo. */
  historico: number[];
  /** "seg 18/01", "06:10" e "Gol" do voo mais barato. */
  voo: { dia: string; hora: string; companhia: string } | null;
  /** O que o histórico do trecho diz do preço; null quando ele não basta para opinar. */
  opiniao: Opiniao | null;
  /** O mais barato de cada data, na última checagem. */
  dias: PrecoDeUmDia[];
}

const companhiaDe = (p: PrecoVisto) => airlineName(normalizeAirline(p.airline));

function diasDe(m: MonitorRow, titulo: string, precos: PrecoVisto[]): PrecoDeUmDia[] {
  return precos.map((p) => ({
    monitorId: m.id,
    origem: m.origin,
    destino: m.destination,
    titulo,
    data: p.flight_date,
    hora: p.departs_local.slice(11, 16),
    companhia: companhiaDe(p),
    precoCents: p.price_cents,
    tipo:
      p.price_cents <= m.target_cents
        ? "alvo"
        : p.price_cents <= nearThreshold(m)
          ? "perto"
          : "acima",
  }));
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
            }
          : null,
        proximos,
      });
      const historico = chartSeries(doMonitor)
        .slice(-30)
        .map((p) => p.cents);
      // O ponto final é o preço escrito ao lado, que não conta voo que já saiu.
      if (maisBarato && historico.length) historico[historico.length - 1] = maisBarato.price_cents;
      const titulo = tituloDe(m.name, m.rule);
      const comPreco = linha.preco != null;
      const opiniao =
        comPreco && maisBarato && input.comparador
          ? input.comparador.opiniao({
              trecho: m,
              data: maisBarato.flight_date,
              cents: maisBarato.price_cents,
              tetoCents: nearThreshold(m),
              confirmado: maisBarato.provider === "serpapi",
            })
          : null;
      return {
        id: m.id,
        origem: m.origin,
        destino: m.destination,
        titulo,
        tipo: linha.estado.tipo,
        precoCents: comPreco ? (ultima?.preco ?? null) : null,
        alvoCents: m.target_cents,
        linha,
        historico,
        // Na lista só entra quem tem opinião; o motivo de não ter fica na tela do monitor.
        opiniao: opiniao?.nivel ? opiniao : null,
        voo:
          comPreco && maisBarato
            ? {
                dia: diaCurto(maisBarato.flight_date),
                hora: maisBarato.departs_local.slice(11, 16),
                companhia: companhiaDe(maisBarato),
              }
            : null,
        // Monitor parado não mostra preço velho como se fosse de agora.
        dias: comPreco
          ? diasDe(
              m,
              titulo,
              precos.filter(
                (p) =>
                  p.check_id === checagens[0]?.id && aindaVaiSair(p.departs_local, m.origin, now),
              ),
            )
          : [],
      };
    }),
  );
}
