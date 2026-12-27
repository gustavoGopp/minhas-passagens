/**
 * A rotina escrita uma vez (doze exemplos aprovados pelo dono em 26/12/2026). Ela não tem
 * tabela própria: mora nos dois monitores semanais, o da ida e o da volta, que continuam com
 * o mesmo histórico de preços. Salvar a rotina muda os dois e tira o que ficou repetido nos
 * outros. Lógica pura.
 */
import { addDays, weekday } from "@/lib/holidays/dates";
import { nearThreshold } from "@/lib/prices/alerts";
import { MAX_TARGET_DATES } from "@/lib/prices/hybrid";
import { MAX_INTERVALOS, type MonitorInput } from "@/lib/prices/schema";
import type { DateRange, MonitorConfig, MonitorRule, WeeklySlot } from "@/lib/prices/types";
import { rotinaDe } from "@/lib/semanas/semanas";

/** Quantas semanas à frente o app olha os preços da rotina. */
export const SEMANAS_DA_ROTINA = 21;

export interface MonitorSalvo extends MonitorConfig {
  name: string | null;
  active: boolean;
}

export interface SentidoDaRotina {
  origin: string;
  destination: string;
  slots: WeeklySlot[];
}

/** O que a pessoa escreve em "Sua rotina". */
export interface DaRotina {
  ida: SentidoDaRotina;
  volta: SentidoDaRotina;
  /** Teto por passagem, o mesmo na ida e na volta. */
  teto_cents: number;
  /** Quanto acima do teto ainda é aceito. */
  margem_cents: number;
  airlines: string[];
  allow_connections: boolean;
}

/** O que gravar para a rotina valer. */
export interface PlanoDaRotina {
  /** `id` ausente: o monitor ainda não existe. */
  ida: { id?: string; input: MonitorInput };
  volta: { id?: string; input: MonitorInput };
  /** Monitores repetidos: param de checar, com o histórico guardado. */
  desligar: string[];
  /** Monitores de datas que ficam só com o que está fora da rotina. */
  encurtar: { id: string; rule: Extract<MonitorRule, { kind: "dates" }> }[];
}

const PADRAO = {
  margin_pct: null,
  max_duration_min: null,
  frequency: "daily",
  provider: "travelpayouts",
} as const;

/**
 * Quantas semanas cabem numa checagem, que olha até 60 datas: as 21 com até dois dias por
 * sentido, menos com mais dias.
 */
export function semanasOlhadas(rotina: Pick<DaRotina, "ida" | "volta">): number {
  const dias = (s: SentidoDaRotina) => new Set(s.slots.map((x) => x.weekday)).size;
  const maior = Math.max(1, dias(rotina.ida), dias(rotina.volta));
  return Math.min(SEMANAS_DA_ROTINA, Math.floor(MAX_TARGET_DATES / maior));
}

/** A rotina de hoje, lida dos monitores semanais; null se não há nenhum. */
export function rotinaNaTela(
  monitores: MonitorSalvo[],
  homeCity: string | null,
): { rotina: DaRotina; tetosDiferentes: boolean } | null {
  const atual = rotinaDe(monitores, homeCity);
  if (!atual) return null;
  const { ida, volta } = atual;
  const ids = [ida, volta].flatMap((s) => (s ? [s.monitores[0].id] : []));
  const [maior, ...outros] = monitores
    .filter((m) => ids.includes(m.id))
    .sort((a, b) => b.target_cents - a.target_cents);
  const paga = {
    teto_cents: maior.target_cents,
    margem_cents: nearThreshold(maior) - maior.target_cents,
    airlines: maior.airlines,
    allow_connections: maior.allow_connections,
  };
  const lado = (s: typeof ida, outro: typeof ida): SentidoDaRotina => {
    const rota = {
      origin: s?.origin ?? outro!.destination,
      destination: s?.destination ?? outro!.origin,
    };
    // Só entram os dias das buscas que salvar a rotina vai juntar numa só.
    const juntas = monitores.filter(
      (m) => ids.includes(m.id) || (mesmaRota(rota, m) && !pedeMais(m, paga, paga.teto_cents)),
    );
    const slots = (s?.monitores ?? [])
      .filter((x) => juntas.some((m) => m.id === x.id))
      .flatMap((x) => x.slots);
    return { ...rota, slots: [...new Map(slots.map((x) => [JSON.stringify(x), x])).values()] };
  };
  return {
    rotina: { ida: lado(ida, volta), volta: lado(volta, ida), ...paga },
    tetosDiferentes: outros.some((m) => m.target_cents !== maior.target_cents),
  };
}

const mesmaRota = (
  a: { origin: string; destination: string },
  b: { origin: string; destination: string },
) => a.origin === b.origin && a.destination === b.destination;

/** Os pedaços do intervalo que a rotina não olha; null se nada dele é da rotina. */
function foraDaRotina(
  r: DateRange,
  slots: WeeklySlot[],
  hoje: string,
  ate: string,
): DateRange[] | null {
  const daRotina = (d: string) =>
    d > hoje &&
    d <= ate &&
    slots.some((s) => s.weekday === weekday(d) && s.from <= r.from && s.to >= r.to);
  const sobras: DateRange[] = [];
  let cortou = false;
  let aberto: DateRange | null = null;
  for (let d = r.start; d <= r.end; d = addDays(d, 1)) {
    if (daRotina(d)) {
      cortou = true;
      aberto = null;
    } else if (aberto) aberto.end = d;
    else sobras.push((aberto = { ...r, start: d, end: d }));
  }
  return cortou ? sobras : null;
}

/** Uma busca com teto maior, conexão ou outra companhia não é repetida: pede outra coisa. */
function pedeMais(
  m: MonitorSalvo,
  rotina: Omit<DaRotina, "ida" | "volta">,
  tetoDeAntes: number,
): boolean {
  if (m.target_cents > Math.max(rotina.teto_cents, tetoDeAntes)) return true;
  if (m.allow_connections && !rotina.allow_connections) return true;
  if (!rotina.airlines.length) return false;
  return !m.airlines.length || m.airlines.some((a) => !rotina.airlines.includes(a));
}

export function planoDaRotina(input: {
  rotina: DaRotina;
  monitores: MonitorSalvo[];
  homeCity: string | null;
  today: string;
}): PlanoDaRotina {
  const { rotina, monitores, today } = input;
  const atual = rotinaDe(monitores, input.homeCity);
  // Sem busca ligada no sentido, a pausada da mesma rota volta, com o histórico dela.
  const dono = (qual: "ida" | "volta") => {
    const ligado = atual?.[qual]?.monitores[0].id;
    return monitores.find((m) =>
      ligado ? m.id === ligado : m.rule.kind === "weekly" && mesmaRota(m, rotina[qual]),
    );
  };
  const donos = { ida: dono("ida"), volta: dono("volta") };
  const novo = (qual: "ida" | "volta") => {
    const m = donos[qual];
    const { origin, destination, slots } = rotina[qual];
    return {
      id: m?.id,
      input: {
        ...PADRAO,
        ...(m && {
          max_duration_min: m.max_duration_min,
          frequency: m.frequency,
          provider: m.provider,
        }),
        name: m?.name ?? (qual === "ida" ? "Ida da rotina" : "Volta da rotina"),
        kind: "weekly" as const,
        origin,
        destination,
        rule: { kind: "weekly" as const, slots },
        horizon_weeks: SEMANAS_DA_ROTINA,
        target_cents: rotina.teto_cents,
        margin_cents: rotina.margem_cents,
        airlines: rotina.airlines,
        allow_connections: rotina.allow_connections,
        active: true,
      },
    };
  };
  const plano: PlanoDaRotina = {
    ida: novo("ida"),
    volta: novo("volta"),
    desligar: [],
    encurtar: [],
  };
  const tetoDeAntes = Math.max(0, donos.ida?.target_cents ?? 0, donos.volta?.target_cents ?? 0);
  const ate = addDays(today, SEMANAS_DA_ROTINA * 7);
  for (const m of monitores) {
    if (!m.active || m.id === plano.ida.id || m.id === plano.volta.id) continue;
    const lado = [rotina.ida, rotina.volta].find((s) => mesmaRota(s, m));
    if (!lado || pedeMais(m, rotina, tetoDeAntes)) continue;
    if (m.rule.kind === "weekly") plano.desligar.push(m.id);
    if (m.rule.kind !== "dates") continue;
    const partes = m.rule.ranges.map((r) => foraDaRotina(r, lado.slots, today, ate));
    if (partes.every((p) => p === null)) continue;
    // O que já passou não segura o monitor ligado.
    const ranges = m.rule.ranges.flatMap((r, i) => partes[i] ?? [r]).filter((r) => r.end >= today);
    // Em pedaços demais o monitor não poderia ser salvo: melhor uma busca repetida.
    if (ranges.length > MAX_INTERVALOS) continue;
    if (ranges.length) plano.encurtar.push({ id: m.id, rule: { kind: "dates", ranges } });
    else plano.desligar.push(m.id);
  }
  return plano;
}
