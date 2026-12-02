import type { CurrencyLine, MonthLine } from "./reports";
import { formatBRL, formatMoney } from "./summary";

/**
 * Textos da tela Gastos (visual A3, docs/DESIGN.md): o total do ano em destaque, cada
 * mês em uma linha, e a linha de apoio só quando há reembolso ou milhas.
 */

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/** "2026-11" → "Novembro de 2026". */
export const nomeDoMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

export const vezes = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "SDU→CGH" → "SDU → CGH": o caractere fica no texto, com espaço dos dois lados. */
export const rotaLegivel = (rota: string) => rota.replace(/\s*→\s*/, " → ");

function apoio(pagoCents: number, reembolsosCents: number, milhas: number, sempre: boolean) {
  if (!sempre && !reembolsosCents && !milhas) return "";
  const pago = reembolsosCents
    ? `Pago ${formatBRL(pagoCents)}, menos ${formatBRL(reembolsosCents)} de reembolso.`
    : `Pago ${formatBRL(pagoCents)}.`;
  return milhas ? `${pago} E ${milhas.toLocaleString("pt-BR")} milhas.` : pago;
}

export const apoioDoMes = (m: MonthLine) => apoio(m.cents, m.refundsCents, m.miles, false);

/** Total líquido de um ano, com a linha de apoio; `null` se o ano não teve compra. */
export function resumoDoAno(meses: MonthLine[], ano: string) {
  const doAno = meses.filter((m) => m.month.startsWith(`${ano}-`));
  if (!doAno.length) return null;
  const soma = (k: "cents" | "refundsCents" | "netCents" | "miles") =>
    doAno.reduce((n, m) => n + m[k], 0);
  return {
    ano,
    liquidoCents: soma("netCents"),
    apoio: apoio(soma("cents"), soma("refundsCents"), soma("miles"), true),
  };
}

/** Aviso das passagens em outra moeda, que não entram em soma nenhuma. */
export function foraDaSoma(outras: CurrencyLine[]): string {
  const n = outras.reduce((t, c) => t + c.count, 0);
  if (!n) return "";
  const valores = outras.map((c) => formatMoney(c.cents, c.currency)).join("; ");
  return `Fora da soma: ${vezes(n, "passagem", "passagens")} em outra moeda (${valores}). Os valores abaixo são só em reais.`;
}
