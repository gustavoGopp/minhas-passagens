/** "Preço no alvo" do Início: só o que ainda interessa comprar. Lógica pura. */
import type { HolidayEvent } from "@/lib/holidays/types";
import type { TrechoDaPessoa } from "./calendario";
import { datasResolvidas, voosNoTrecho } from "./resolvidas";
import type { MonitorRule } from "./types";
import { aindaVaiSair, type PrecoVisto } from "./ultimo-preco";

export interface ChecagemComPreco {
  id: string;
  monitor_id: string;
  checked_at: string;
  min_price_cents: number | null;
}

/** A última checagem com preço de cada monitor, quando o menor preço está no alvo. */
export function checagensNoAlvo<C extends ChecagemComPreco>(
  monitores: { id: string; target_cents: number }[],
  checagens: C[],
): C[] {
  return monitores.flatMap((m) => {
    const [ultima] = checagens
      .filter((c) => c.monitor_id === m.id && c.min_price_cents != null)
      .sort((a, b) => b.checked_at.localeCompare(a.checked_at));
    return ultima && ultima.min_price_cents! <= m.target_cents ? [ultima] : [];
  });
}

/**
 * Monitores com preço no alvo em algum voo que ainda vai sair e a pessoa não comprou, com o menor
 * desses preços. Checagem sem o preço de cada data guardado vale pelo menor preço dela.
 */
export function alvosPelaFrente(input: {
  monitores: {
    id: string;
    name: string | null;
    origin: string;
    destination: string;
    rule: MonitorRule;
    target_cents: number;
  }[];
  checagens: ChecagemComPreco[];
  precos: Omit<PrecoVisto, "airline">[];
  trechos: TrechoDaPessoa[];
  holidays: HolidayEvent[];
  now: string;
  /** Dias que a pessoa não cobra neste monitor (src/lib/semanas/na-busca.ts). */
  semCobranca?: (m: { origin: string; destination: string; rule: MonitorRule }) => Set<string>;
}): { id: string; nome: string; cents: number }[] {
  return checagensNoAlvo(input.monitores, input.checagens).flatMap((c) => {
    const m = input.monitores.find((x) => x.id === c.monitor_id)!;
    const daChecagem = input.precos.filter((p) => p.check_id === c.id);
    const compradas = datasResolvidas(
      m.rule,
      daChecagem.map((p) => p.flight_date),
      voosNoTrecho(input.trechos, m),
      input.holidays,
    );
    const semCobranca = input.semCobranca?.(m);
    const cents = daChecagem.length
      ? Math.min(
          ...daChecagem
            .filter(
              (p) =>
                !compradas.has(p.flight_date) &&
                !semCobranca?.has(p.flight_date) &&
                aindaVaiSair(p.departs_local, m.origin, input.now),
            )
            .map((p) => p.price_cents),
        )
      : c.min_price_cents!;
    if (cents > m.target_cents) return [];
    return [{ id: m.id, nome: m.name ?? `${m.origin} → ${m.destination}`, cents }];
  });
}
