/**
 * Agência ou companhia: por quanto cada uma vende o mesmo voo. Os avisos olham o preço do
 * Google, mas o dono já comprou de agência por menos; por duas semanas o app mede a diferença
 * (última entrega, 27/12/2026). Só mede: não muda aviso, teto nem tela. Lógica pura.
 */
import { emRecuperacaoJudicial } from "@/lib/comprar/risco";
import {
  numeroDoVoo,
  type OpcaoDeCompra,
  type VooExato,
} from "@/lib/prices/providers/serpapi-compra";

/** Como fica guardado em `google_do_dia.vendas`. */
export interface Vendas {
  voo: string;
  companhia_cents: number | null;
  agencia: string | null;
  agencia_cents: number | null;
  /** A agência mais barata sem risco de quebrar (`emRecuperacaoJudicial`). */
  segura: string | null;
  segura_cents: number | null;
}

type Venda = Pick<OpcaoDeCompra, "vendedor" | "companhia" | "cents">;

export function compararVendas(opcoes: Venda[], voo: string): Vendas {
  const menor = (cabe: (o: Venda) => boolean) =>
    opcoes.filter(cabe).sort((a, b) => a.cents - b.cents)[0];
  const companhia = menor((o) => o.companhia);
  const agencia = menor((o) => !o.companhia);
  const segura = menor((o) => !o.companhia && !emRecuperacaoJudicial(o.vendedor));
  return {
    voo,
    companhia_cents: companhia?.cents ?? null,
    agencia: agencia?.vendedor ?? null,
    agencia_cents: agencia?.cents ?? null,
    segura: segura?.vendedor ?? null,
    segura_cents: segura?.cents ?? null,
  };
}

export interface VooVisto {
  origin: string;
  destination: string;
  date: string;
  airline: string;
  flightNumber: string | null;
  cents: number;
}

type Data = Pick<VooVisto, "origin" | "destination" | "date">;
const chave = (v: Data) => `${v.origin}|${v.destination}|${v.date}`;

/**
 * O voo a comparar hoje: o mais barato de uma data ainda não comparada, no sentido contrário
 * ao da última vez quando houver. `feitas`: da mais nova para a mais antiga.
 */
export function escolherVoo(vistos: VooVisto[], feitas: Data[]): VooExato | null {
  const jaFoi = new Set(feitas.map(chave));
  const candidatos = vistos
    .flatMap((v) => {
      const numero = numeroDoVoo(v.airline, v.flightNumber);
      return numero && !jaFoi.has(chave(v)) ? [{ ...v, numero }] : [];
    })
    .sort((a, b) => a.cents - b.cents || a.date.localeCompare(b.date));
  const ultima = feitas[0];
  const v = candidatos.find((c) => c.origin !== ultima?.origin) ?? candidatos[0];
  return v
    ? { origin: v.origin, destination: v.destination, date: v.date, numero: v.numero }
    : null;
}
