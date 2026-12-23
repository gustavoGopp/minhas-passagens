import type { NotifyEvent } from "@/lib/notify/events";
import { SERPAPI_MONTHLY_CAP } from "./hybrid";

// Quando o Google Flights (SerpApi) está parado, e o que dizer à pessoa (tabela 1,
// aprovada pelo dono em 23/12/2026, issue 119). Contas puras; a leitura do banco está em
// google-situacao.ts.

/** Motivos gravados em price_calendar_pilot.error e price_checks.near_skipped. */
export const COTA_DO_MES = "cota do mês";
export const CHAVE_RECUSADA = "chave recusada";

/** O que aconteceu numa busca (ou tentativa) no Google neste mês. */
export interface EventoDoGoogle {
  em: string;
  /** Buscas feitas (0: tentativa pulada, com o motivo). */
  buscas: number;
  motivo: string | null;
}

export type GoogleParado = { tipo: "cota"; volta: string } | { tipo: "chave" } | null;

/** 1º dia do mês seguinte (UTC, como a contagem da cota), "01/01". */
function primeiroDoMesSeguinte(nowIso: string): string {
  const [ano, mes] = nowIso.split("-").map(Number);
  return `01/${String(new Date(Date.UTC(ano, mes, 1)).getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Vale o último acontecimento que diz algo: acabou a cota, a chave foi recusada ou uma
 * busca deu certo. Falha isolada (rede, formato) não muda a situação nem aparece na tela.
 */
export function googleParado(input: {
  /** Acontecimentos deste mês, em qualquer ordem. */
  eventos: EventoDoGoogle[];
  now: string;
  /** Quando a chave foi salva: recusa anterior a isso não vale mais. */
  chaveSalvaEm: string;
}): GoogleParado {
  const cota = { tipo: "cota", volta: primeiroDoMesSeguinte(input.now) } as const;
  if (input.eventos.reduce((n, e) => n + e.buscas, 0) >= SERPAPI_MONTHLY_CAP) return cota;
  const conclusivos = input.eventos.filter(
    (e) => e.motivo === COTA_DO_MES || e.motivo === CHAVE_RECUSADA || (e.buscas > 0 && !e.motivo),
  );
  const ultima = Math.max(0, ...conclusivos.map((e) => Date.parse(e.em)));
  const motivos = conclusivos.filter((e) => Date.parse(e.em) === ultima).map((e) => e.motivo);
  if (motivos.includes(CHAVE_RECUSADA))
    return ultima > Date.parse(input.chaveSalvaEm) ? { tipo: "chave" } : null;
  return motivos.includes(COTA_DO_MES) ? cota : null;
}

/** A frase da tela Preços. */
export function fraseDoGoogleParado(g: NonNullable<GoogleParado>): string {
  return g.tipo === "cota"
    ? `Google Flights parado até ${g.volta}: acabaram as buscas do mês. A fonte grátis continua.`
    : "O Google Flights recusou a chave. Confira em Mais → Integrações.";
}

/** O aviso da cota, um por mês (a chave do aviso leva o mês). Chave recusada fica só na tela. */
export function avisoDoGoogleParado(g: GoogleParado, nowIso: string): NotifyEvent | null {
  if (g?.tipo !== "cota") return null;
  return {
    key: `google-cota:${nowIso.slice(0, 7)}`,
    title: `Google Flights parado até ${g.volta}`,
    body: "Acabaram as buscas do mês. A fonte grátis continua, e os avisos de preço dela também.",
    path: "/app/monitor",
    urgent: false,
  };
}
