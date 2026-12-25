/** O endereço da tela que abre a compra de um voo exato (regra 11). Lógica pura. */
import { z } from "zod";
import { normalizeAirline } from "@/lib/prices/filter";
import { numeroDoVoo, type VooExato } from "@/lib/prices/providers/serpapi-compra";

export interface VooParaAbrir extends VooExato {
  time: string;
  airline: string;
  /** O preço que o app tinha visto. */
  cents: number;
  /** O monitor que viu o preço, para "Ver outros preços". */
  monitorId: string | null;
}

/** O caminho no app; null se a fonte não disse o número do voo. */
export function caminhoDaCompra(
  v: Omit<VooParaAbrir, "numero"> & { flightNumber: string | null },
): string | null {
  const numero = numeroDoVoo(v.airline, v.flightNumber);
  if (!numero) return null;
  const p = new URLSearchParams({
    de: v.origin,
    para: v.destination,
    dia: v.date,
    hora: v.time,
    voo: numero,
    visto: String(v.cents),
  });
  if (v.monitorId) p.set("monitor", v.monitorId);
  return `/app/comprar?${p}`;
}

const aeroporto = z.string().regex(/^[A-Z]{3}$/);
const enderecoSchema = z
  .object({
    de: aeroporto,
    para: aeroporto,
    dia: z.iso.date(),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    voo: z.string().regex(/^[A-Z0-9]{2}\d{1,4}$/),
    visto: z.string().regex(/^[1-9]\d{0,8}$/),
    monitor: z.uuid().nullish().catch(null),
  })
  .refine((v) => v.de !== v.para);

/** O voo do endereço; null se ele veio incompleto ou alterado. */
export function lerVoo(params: Record<string, unknown>): VooParaAbrir | null {
  const lido = enderecoSchema.safeParse(params);
  if (!lido.success) return null;
  const v = lido.data;
  return {
    origin: v.de,
    destination: v.para,
    date: v.dia,
    time: v.hora,
    airline: normalizeAirline(v.voo.slice(0, 2)),
    numero: v.voo,
    cents: Number(v.visto),
    monitorId: v.monitor ?? null,
  };
}
