import { airportTimeZone } from "@/lib/airports";
import { airlineName } from "./airlines";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "./draft";
import { semValor, type CurrencyLine, type MonthLine } from "./reports";
import { formatBRL, formatMoney } from "./summary";
import { utcToLocal } from "./time";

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

function apoio(
  pagoCents: number,
  reembolsosCents: number,
  creditoCents: number,
  milhas: number,
  sempre: boolean,
) {
  if (!sempre && !reembolsosCents && !creditoCents && !milhas) return "";
  const menos = [
    reembolsosCents ? `${formatBRL(reembolsosCents)} de reembolso` : "",
    creditoCents ? `${formatBRL(creditoCents)} de crédito` : "",
  ]
    .filter(Boolean)
    .join(" e ");
  const pago = menos
    ? `Pago ${formatBRL(pagoCents)}, menos ${menos}.`
    : `Pago ${formatBRL(pagoCents)}.`;
  return milhas ? `${pago} E ${milhas.toLocaleString("pt-BR")} milhas.` : pago;
}

/** Linha de apoio do mês; as passagens sem valor vêm no fim (issue 120). */
export const apoioDoMes = (m: MonthLine) =>
  [
    apoio(m.cents, m.refundsCents, m.creditCents, m.miles, false),
    m.semValor ? `${m.semValor} sem valor.` : "",
  ]
    .filter(Boolean)
    .join(" ");

/** Total líquido de um ano, com a linha de apoio; `null` se o ano não teve compra. */
export function resumoDoAno(meses: MonthLine[], ano: string) {
  const doAno = meses.filter((m) => m.month.startsWith(`${ano}-`));
  if (!doAno.length) return null;
  const soma = (k: "cents" | "refundsCents" | "creditCents" | "netCents" | "miles" | "semValor") =>
    doAno.reduce((n, m) => n + m[k], 0);
  return {
    ano,
    liquidoCents: soma("netCents"),
    apoio: apoio(soma("cents"), soma("refundsCents"), soma("creditCents"), soma("miles"), true),
    semValor: soma("semValor"),
  };
}

/** "3 passagens sem valor ficam fora da soma." ou "" (issue 120). */
export function semValorDoAno(resumo: ReturnType<typeof resumoDoAno>): string {
  const n = resumo?.semValor ?? 0;
  if (!n) return "";
  return n === 1
    ? "1 passagem sem valor fica fora da soma."
    : `${n} passagens sem valor ficam fora da soma.`;
}

export interface PassagemSemValor {
  id: string;
  /** "SDU → CGH": o primeiro trecho. */
  rota: string;
  /** Data do primeiro trecho, no horário do aeroporto ("20/12/2026"). */
  data: string;
  companhia: string;
}

/** Passagens sem valor, da compra mais nova para a mais velha, para preencher (issue 120). */
export function passagensSemValor(
  bookings: BookingRow[],
  flights: FlightRow[],
): PassagemSemValor[] {
  return bookings
    .filter(semValor)
    .sort((a, b) => (b.purchased_on ?? "").localeCompare(a.purchased_on ?? ""))
    .map((b) => {
      const [primeiro] = flights
        .filter((f) => f.booking_id === b.id)
        .sort((x, y) => x.departs_at.localeCompare(y.departs_at));
      const local = primeiro
        ? utcToLocal(primeiro.departs_at, airportTimeZone(primeiro.origin) ?? DEFAULT_TZ)
        : "";
      return {
        id: b.id,
        rota: primeiro ? `${primeiro.origin} → ${primeiro.destination}` : "",
        data: local ? local.slice(0, 10).split("-").reverse().join("/") : "",
        companhia: airlineName(b.airline),
      };
    });
}

/** Aviso das passagens em outra moeda, que não entram em soma nenhuma. */
export function foraDaSoma(outras: CurrencyLine[]): string {
  const n = outras.reduce((t, c) => t + c.count, 0);
  if (!n) return "";
  const valores = outras.map((c) => formatMoney(c.cents, c.currency)).join("; ");
  return `Fora da soma: ${vezes(n, "passagem", "passagens")} em outra moeda (${valores}). Os valores abaixo são só em reais.`;
}
