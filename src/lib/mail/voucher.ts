import { z } from "zod";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { parseMoney } from "@/lib/trips/money";
import type { CreditRow } from "@/lib/trips/rules";
import { isRealDate, utcToLocal } from "@/lib/trips/time";
import { senderDomain } from "./prefilter";

/**
 * Voucher que a companhia manda por e-mail (regra 4 da quinta entrega): lido sem IA, fica
 * esperando em Créditos até a pessoa confirmar. Conhece só o formato real que já chegou, o
 * da Azul: "Valor: R$ …" seguido de "Nº do voucher: …". Outro formato segue o caminho de
 * sempre e não vira voucher. Lógica pura.
 */
const voucherSchema = z.object({
  companhia: z.string().min(1).max(80),
  numero: z.string().regex(/^[A-Z0-9]{6,40}$/),
  valorCents: z.number().int().positive(),
  emitidoEm: z.string().refine(isRealDate),
  validade: z.string().refine(isRealDate).nullable(),
  reserva: z
    .string()
    .regex(/^[A-Z0-9]{5,8}$/)
    .nullable(),
});
export type Voucher = z.infer<typeof voucherSchema>;

/** Só o site da própria companhia: "voucher" de agência é o comprovante da viagem. */
const COMPANHIAS = [
  ["Azul", ["voeazul.com.br", "voeazul-news.com.br", "tudoazul.com.br"]],
  ["Gol", ["voegol.com.br"]],
  ["LATAM", ["latam.com", "latamairlines.com"]],
] as const;

const companhiaDe = (de: string) => {
  const dominio = senderDomain(de);
  return COMPANHIAS.find(([, sites]) =>
    sites.some((s) => dominio === s || dominio.endsWith(`.${s}`)),
  )?.[0];
};

const VALOR_E_NUMERO =
  /Valor:\s*R\$\s*([\d.,]+)\s+N\S{0,8}\s*do voucher:\s*([A-Z0-9]{6,40})(?![A-Z0-9])/gi;
const VALIDADE =
  /(?:data m[áa]xima|v[áa]lid[ao] at[ée]|validade)[^\d]{0,100}(\d{2})\/(\d{2})\/(\d{4})/i;
const RESERVA = /c[óo]digo da reserva:\s*([A-Z0-9]{5,8})(?![A-Z0-9])/i;

export function lerVouchers(email: { de: string; texto: string; recebidoEm: string }): Voucher[] {
  const companhia = companhiaDe(email.de);
  if (!companhia || Number.isNaN(Date.parse(email.recebidoEm))) return [];
  const [, dia, mes, ano] = VALIDADE.exec(email.texto) ?? [];
  const validade = ano ? `${ano}-${mes}-${dia}` : "";
  return [...email.texto.matchAll(VALOR_E_NUMERO)].flatMap(([, valor, numero]) => {
    const lido = parseMoney(valor);
    const v = voucherSchema.safeParse({
      companhia,
      numero: numero.toUpperCase(),
      valorCents: lido.ok ? lido.cents : null,
      emitidoEm: utcToLocal(email.recebidoEm, DEFAULT_TZ).slice(0, 10),
      validade: isRealDate(validade) ? validade : null,
      reserva: RESERVA.exec(email.texto)?.[1]?.toUpperCase() ?? null,
    });
    return v.success ? [v.data] : [];
  });
}

/**
 * O voucher espera na mesma tabela das passagens encontradas (import_candidates), com
 * `{ voucher }` no lugar do rascunho: assim não pede mudança no banco. Quem lê passagens
 * pula estas linhas (candidatos.ts).
 */
export function voucherGuardado(json: unknown): Voucher | null {
  const lido = z.object({ voucher: voucherSchema }).safeParse(json);
  return lido.success ? lido.data.voucher : null;
}

export interface VoucherAchado {
  id: string;
  /** Id do e-mail no Gmail, para abrir o original. */
  messageId: string | null;
  voucher: Voucher;
}

const notaDoVoucher = (v: Pick<Voucher, "numero">) => `Voucher ${v.numero}`;
const comNumero = (c: CreditRow) => /\bVoucher [A-Z0-9]{6,40}\b/.test(c.notes ?? "");

function jaRegistrado(v: Voucher, credits: CreditRow[]): boolean {
  return credits.some((c) => {
    if (c.notes?.includes(v.numero)) return true;
    // Registrado à mão, sem o número: a mesma companhia, o mesmo valor e a mesma validade.
    return (
      !comNumero(c) &&
      c.kind === "credit" &&
      (c.provider ?? "").toLowerCase().includes(v.companhia.toLowerCase()) &&
      c.amount_cents === v.valorCents &&
      c.expires_on === v.validade
    );
  });
}

/** Os que ainda valem, não estão em Créditos e não repetem outro e-mail. */
export function paraConfirmar(
  achados: VoucherAchado[],
  credits: CreditRow[],
  hoje: string,
): VoucherAchado[] {
  return achados.filter(
    ({ voucher: v }, i) =>
      !(v.validade && v.validade < hoje) &&
      !jaRegistrado(v, credits) &&
      achados.findIndex((x) => x.voucher.numero === v.numero) === i,
  );
}

/** A linha de Créditos do voucher confirmado. Sem passagem: não é desconto do que foi pago. */
export function creditoDoVoucher(v: Voucher): Omit<CreditRow, "id"> {
  return {
    booking_id: null,
    kind: "credit",
    provider: v.companhia,
    amount_cents: v.valorCents,
    remaining_cents: v.valorCents,
    currency: "BRL",
    issued_on: v.emitidoEm,
    expires_on: v.validade,
    notes: `${notaDoVoucher(v)}${v.reserva ? `, da reserva ${v.reserva}` : ""}.`,
  };
}
