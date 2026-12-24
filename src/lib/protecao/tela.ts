/** O que a tela de ajuda lê do endereço e mostra dos próximos voos. Lógica pura. */
import { z } from "zod";
import { airportTimeZone } from "@/lib/airports";
import { addDays } from "@/lib/holidays/dates";
import { safeBuyUrl } from "@/lib/prices/buy-link";
import { diaEHora } from "@/lib/prices/detalhe";
import type { Offer } from "@/lib/prices/types";
import { airlineName } from "@/lib/trips/airlines";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { formatBRL } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";
import { numeroDoVoo } from "@/lib/trips/visual";
import type { Caso } from "./direitos";

const voo = z.uuid();
const enderecoSchema = z.discriminatedUnion("caso", [
  z.object({ voo, caso: z.literal("cancelado") }),
  z.object({
    voo,
    caso: z.literal("atrasado"),
    minutos: z.coerce.number().int().positive().max(4320),
  }),
  z.object({ voo, caso: z.literal("mudou"), para: z.iso.datetime() }),
]);

/** O voo e o caso do endereço que `telaDaAjuda` escreve; null se ele foi mexido. */
export function casoDoEndereco(
  busca: Record<string, string | string[] | undefined>,
): { voo: string; caso: Caso } | null {
  const lido = enderecoSchema.safeParse(busca);
  if (!lido.success) return null;
  const e = lido.data;
  switch (e.caso) {
    case "cancelado":
      return { voo: e.voo, caso: { tipo: "cancelado" } };
    case "atrasado":
      return { voo: e.voo, caso: { tipo: "atrasado", minutos: e.minutos } };
    case "mudou":
      return { voo: e.voo, caso: { tipo: "mudou", para: e.para } };
  }
}

export interface LinhaDeVoo {
  dia: string;
  hora: string;
  quem: string;
  preco: string;
  url: string | null;
}

export function linhasDosVoos(voos: Offer[], origem: string, now: string): LinhaDeVoo[] {
  const hoje = utcToLocal(now, airportTimeZone(origem) ?? DEFAULT_TZ).slice(0, 10);
  return voos.map((o) => ({
    dia: o.date === hoje ? "Hoje" : o.date === addDays(hoje, 1) ? "Amanhã" : diaEHora(o.date),
    hora: o.time,
    quem: [airlineName(o.airline), numeroDoVoo(o.flightNumber, o.airline)]
      .filter(Boolean)
      .join(" "),
    preco: formatBRL(o.priceCents),
    url: safeBuyUrl(o.bookingUrl),
  }));
}
