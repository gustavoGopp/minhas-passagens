// Cota da SerpApi (Google Flights): a regra das buscas está em calendario.ts.
/**
 * Dias do piloto antigo (busca dos próximos 14 dias, desligada em 04/12). A tela
 * /app/monitor/piloto ainda mostra o histórico dele e cita este número.
 */
export const NEAR_DAYS = 14;
/** Teto mensal de buscas na SerpApi (o plano grátis tem 250; sobra folga para "Verificar agora"). */
export const SERPAPI_MONTHLY_CAP = 240;
/** Máximo de datas por checagem: evita que um monitor grande estoure o tempo do agendador. */
export const MAX_TARGET_DATES = 60;

/**
 * Quantas buscas da SerpApi ainda cabem agora: o menor entre o teto mensal menos o
 * já usado (contado no banco) e o saldo informado pela própria SerpApi (com folga de 10).
 */
export function serpapiAllowance(input: {
  usedThisMonth: number;
  searchesLeft: number | null;
  cap?: number;
}): number {
  const byCap = (input.cap ?? SERPAPI_MONTHLY_CAP) - input.usedThisMonth;
  const byAccount = input.searchesLeft == null ? Infinity : input.searchesLeft - 10;
  return Math.max(0, Math.min(byCap, byAccount));
}

/** Início do mês (UTC) para contar as buscas usadas. */
export function monthStart(nowIso: string): string {
  return `${nowIso.slice(0, 7)}-01T00:00:00.000Z`;
}
