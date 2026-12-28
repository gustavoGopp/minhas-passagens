/**
 * O preço que a linha do monitor mostra: o menor da última checagem, só de voo que ainda
 * vai sair, e quanto custava a mesma data na checagem anterior. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

export interface PrecoVisto {
  check_id: string | null;
  flight_date: string;
  /** Hora local do aeroporto de saída: "2026-12-07T06:10". */
  departs_local: string;
  airline: string;
  price_cents: number;
  /** A fonte que viu o preço; só o Google (`serpapi`) confirma. */
  provider?: string | null;
  observed_at?: string;
}

export function aindaVaiSair(departsLocal: string, origin: string, now: string): boolean {
  const agora = utcToLocal(now, airportTimeZone(origin) ?? DEFAULT_TZ);
  return departsLocal.slice(0, 16) > agora.slice(0, 16);
}

const maisBaratoDe = (precos: PrecoVisto[]) =>
  precos.reduce<PrecoVisto | null>(
    (menor, p) => (menor && menor.price_cents <= p.price_cents ? menor : p),
    null,
  );

export function ultimoPreco(input: {
  /** Checagens do monitor que deram certo, da mais nova para a mais velha. */
  checagens: { id: string; min_price_cents: number | null }[];
  /** Os preços guardados das duas primeiras. */
  precos: PrecoVisto[];
  origin: string;
  now: string;
}): {
  /** `jaPartiram`: havia preço, mas só de voo que já saiu. */
  ultima: { preco: number | null; anterior: number | null; jaPartiram?: true } | null;
  maisBarato: PrecoVisto | null;
} {
  const [nova, velha] = input.checagens;
  if (!nova) return { ultima: null, maisBarato: null };
  const daNova = input.precos.filter((p) => p.check_id === nova.id);
  if (!daNova.length)
    return { ultima: { preco: nova.min_price_cents, anterior: null }, maisBarato: null };
  const maisBarato = maisBaratoDe(
    daNova.filter((p) => aindaVaiSair(p.departs_local, input.origin, input.now)),
  );
  if (!maisBarato)
    return { ultima: { preco: null, anterior: null, jaPartiram: true }, maisBarato: null };
  const antes = maisBaratoDe(
    input.precos.filter(
      (p) => velha && p.check_id === velha.id && p.flight_date === maisBarato.flight_date,
    ),
  );
  return {
    ultima: { preco: maisBarato.price_cents, anterior: antes?.price_cents ?? null },
    maisBarato,
  };
}
