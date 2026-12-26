import { airportTimeZone } from "@/lib/airports";
import { addDays } from "@/lib/holidays/dates";
import { checkinState } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { localToUtc, utcToLocal } from "@/lib/trips/time";

/**
 * O cartão de embarque que a pessoa guarda: uma imagem por trecho, só no localStorage do
 * aparelho, nunca no servidor (exemplos 22 e 23 aprovados pelo dono em 26/12/2026). Some
 * no dia seguinte ao voo e ao sair da conta.
 */
export const PREFIXO_DO_CARTAO = "mp_cartao_v1:";
export const chaveDoCartao = (flightId: string) => PREFIXO_DO_CARTAO + flightId;

export interface CartaoGuardado {
  /** A imagem inteira, como data: URL em JPEG. */
  imagem: string;
  /** Instante, em ms, em que ela deixa de valer. */
  apaga: number;
}

type Trecho = Pick<FlightRow, "airline" | "origin" | "departs_at" | "checkin_done">;

/** Meio-dia do dia seguinte: o voo da noite que atrasa e sai de madrugada ainda tem o cartão. */
export function apagaCartaoEm(f: Pick<Trecho, "origin" | "departs_at">): number {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  const amanha = addDays(utcToLocal(f.departs_at, tz).slice(0, 10), 1);
  return Date.parse(localToUtc(`${amanha}T12:00`, tz));
}

/** Antes do check-in abrir não existe cartão; ônibus não tem. */
export function cabeCartao(f: Trecho, now: string): boolean {
  const { state } = checkinState(f, now);
  return state !== "none" && state !== "not_open" && Date.parse(now) < apagaCartaoEm(f);
}

/**
 * A imagem guardada, se ainda vale. Não pode usar nada de fora dela mesma: a página sem
 * internet (src/app/offline/route.ts) a leva copiada como texto.
 */
export function cartaoValido(raw: string | null, agora: number): string | null {
  try {
    const c = JSON.parse(raw || "null");
    const serve =
      c &&
      typeof c.imagem === "string" &&
      c.imagem.startsWith("data:image/jpeg;base64,") &&
      typeof c.apaga === "number" &&
      agora < c.apaga;
    return serve ? c.imagem : null;
  } catch {
    return null;
  }
}

/** As chaves de cartão que já podem sair do aparelho. */
export const vencidos = (itens: [string, string][], agora: number): string[] =>
  itens
    .filter(([k, v]) => k.startsWith(PREFIXO_DO_CARTAO) && cartaoValido(v, agora) === null)
    .map(([k]) => k);

/** Cabe no aparelho e o código continua legível. */
const MAIOR_LADO = 2000;

export function tamanhoDoCartao(largura: number, altura: number) {
  const escala = Math.min(1, MAIOR_LADO / Math.max(largura, altura));
  return { largura: Math.round(largura * escala), altura: Math.round(altura * escala) };
}
