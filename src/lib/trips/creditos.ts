import type { CreditRow } from "./rules";
import { formatBRL, formatMoney } from "./summary";

/**
 * Textos da tela Créditos e reembolsos (visual A3, docs/DESIGN.md): o saldo para usar
 * em destaque, o próximo vencimento, e cada registro com situação em palavra.
 */

/** Tom da situação: "feito" e "valido" em verde; "prazo" e "fim" neutros, com ícone próprio. */
export type TomDoCredito = "feito" | "valido" | "prazo" | "fim";

/** Créditos que vencem em até 30 dias dizem quantos dias faltam. */
const PERTO_DE_VENCER = 30;

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const diasAte = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
const saldoDe = (c: CreditRow) => c.remaining_cents ?? c.amount_cents;
const vencido = (c: CreditRow, hoje: string) => c.expires_on != null && c.expires_on < hoje;

function quandoVence(dias: number) {
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
}

export function situacaoDoCredito(
  c: CreditRow,
  hoje: string,
): { palavra: string; tom: TomDoCredito } {
  if (c.kind === "refund") return { palavra: "Recebido", tom: "feito" };
  if (vencido(c, hoje)) return { palavra: "Vencido", tom: "fim" };
  if (saldoDe(c) <= 0) return { palavra: "Usado", tom: "fim" };
  if (!c.expires_on) return { palavra: "Sem validade", tom: "valido" };
  const dias = diasAte(hoje, c.expires_on);
  if (dias <= PERTO_DE_VENCER) return { palavra: quandoVence(dias), tom: "prazo" };
  return { palavra: `Vale até ${dataBr(c.expires_on)}`, tom: "valido" };
}

export function descricaoDoCredito(c: CreditRow): string {
  if (c.kind === "refund") return `Reembolso em dinheiro, recebido em ${dataBr(c.issued_on)}`;
  const base = `Crédito de ${formatMoney(c.amount_cents, c.currency)}, emitido em ${dataBr(c.issued_on)}`;
  const resta = saldoDe(c);
  return resta !== c.amount_cents && resta > 0
    ? `${base}. Resta ${formatMoney(resta, c.currency)}`
    : base;
}

const paraUsar = (credits: CreditRow[], hoje: string) =>
  credits.filter(
    (c) => c.kind === "credit" && c.currency === "BRL" && !vencido(c, hoje) && saldoDe(c) > 0,
  );

/** Saldo em reais dos créditos válidos e com saldo. */
export function saldoTotal(credits: CreditRow[], hoje: string) {
  const ativos = paraUsar(credits, hoje);
  return { cents: ativos.reduce((n, c) => n + saldoDe(c), 0), quantos: ativos.length };
}

/** "O próximo vence em 18 dias: Gol, R$ 200,00." ou `null` se nenhum tem validade. */
export function proximoVencimento(credits: CreditRow[], hoje: string): string | null {
  const [c] = paraUsar(credits, hoje)
    .filter((x) => x.expires_on)
    .sort((a, b) => a.expires_on!.localeCompare(b.expires_on!));
  if (!c) return null;
  const quando = quandoVence(diasAte(hoje, c.expires_on!));
  const fornecedor = c.provider ?? "sem fornecedor";
  return `O próximo ${quando.toLowerCase()}: ${fornecedor}, ${formatBRL(saldoDe(c))}.`;
}
