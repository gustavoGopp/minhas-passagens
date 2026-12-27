/**
 * Leitura de monitores vindos do banco (P27). A coluna `rule` é JSON livre e os
 * tipos de texto (kind, frequency, provider) só têm a trava do banco: aqui a linha
 * é conferida antes de virar MonitorRow, no lugar de uma conversão forçada.
 *
 * Confere a forma, não os limites do formulário (schema.ts): um monitor gravado
 * antes de um limite novo continua sendo lido.
 */
import { z } from "zod";
import { FREQUENCIES, MONITOR_KINDS, PRICE_PROVIDERS, type MonitorRule } from "./types";

/** As colunas que `lerLinhaDoMonitor` confere. */
export const MONITOR_COLS =
  "id, user_id, name, kind, origin, destination, rule, horizon_weeks, target_cents, margin_cents, margin_pct, airlines, allow_connections, max_duration_min, frequency, provider, active, next_check_at, last_checked_at, last_error, created_at, long_weekend, para, comprada_em";

const janela = { from: z.string(), to: z.string() };

export const regraGravadaSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("weekly"),
    slots: z.array(z.object({ weekday: z.number().int(), ...janela })),
  }),
  z.object({
    kind: z.literal("dates"),
    ranges: z.array(z.object({ start: z.string(), end: z.string(), ...janela })),
  }),
  z.object({
    kind: z.literal("holiday"),
    leg: z.enum(["outbound", "return"]),
    window: z.object(janela),
    secondWindow: z.object(janela).optional(),
  }),
]) satisfies z.ZodType<MonitorRule>;

const aeroporto = z.string().transform((s) => s.trim());
const numero = z.coerce.number();

const linhaSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  name: z.string().nullable(),
  kind: z.enum(MONITOR_KINDS),
  origin: aeroporto,
  destination: aeroporto,
  rule: regraGravadaSchema,
  horizon_weeks: numero,
  target_cents: numero,
  margin_cents: numero.nullable(),
  margin_pct: numero.nullable(),
  airlines: z
    .array(z.string())
    .nullish()
    .transform((a) => a ?? []),
  allow_connections: z.boolean(),
  max_duration_min: numero.nullable(),
  frequency: z.enum(FREQUENCIES),
  provider: z.enum(PRICE_PROVIDERS),
  active: z.boolean(),
  next_check_at: z.string().nullable(),
  last_checked_at: z.string().nullable(),
  last_error: z.string().nullable(),
  created_at: z.string(),
  /** Só nos monitores de "Monitorar este feriadão"; o agendador nem pede a coluna. */
  long_weekend: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  /**
   * De quem é a busca, na aba Pessoas; null, de quem usa o app. Sem valor padrão: uma leitura
   * que esquecesse a coluna trataria a busca de outra pessoa como da rotina.
   */
  para: z.string().nullable(),
  comprada_em: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
});

export type LinhaDoMonitor = z.output<typeof linhaSchema>;

/** Onde a linha falhou, sem copiar o valor (pode ser dado pessoal). */
function ondeFalhou(error: z.ZodError): string {
  return error.issues.map((i) => i.path.join(".") || "(raiz)").join(", ");
}

/** Lê a regra gravada de um monitor. Lança erro que cita só o id e o campo. */
export function lerRegraGravada(json: unknown, monitorId: string): MonitorRule {
  const r = regraGravadaSchema.safeParse(json);
  if (!r.success)
    throw new Error(`Regra do monitor ${monitorId} fora do formato (${ondeFalhou(r.error)})`);
  return r.data;
}

/** Lê uma linha de price_monitors. Lança erro que cita só o id e os campos. */
export function lerLinhaDoMonitor(linha: unknown): LinhaDoMonitor {
  const r = linhaSchema.safeParse(linha);
  if (!r.success) {
    const id = z.object({ id: z.string() }).safeParse(linha);
    throw new Error(
      `Monitor ${id.success ? id.data.id : "sem id"} fora do formato (${ondeFalhou(r.error)})`,
    );
  }
  return r.data;
}
