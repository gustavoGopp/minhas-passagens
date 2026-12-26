import { rascunhoGuardado } from "@/lib/trips/draft";
import type { EmailPendente } from "./mudancas";
import { voucherGuardado, type VoucherAchado } from "./voucher";

/** Colunas de import_candidates que os leitores abaixo usam. */
export const COLUNAS_DO_CANDIDATO =
  "id, received_at, created_at, draft, mail_messages(class, provider_message_id, scan_id)";

interface LinhaCandidata {
  id: unknown;
  received_at: unknown;
  created_at?: unknown;
  draft: unknown;
  mail_messages?: unknown;
}

export type Achado = EmailPendente & {
  criadoEm: string;
  messageId: string | null;
  /** A leitura do Gmail que trouxe o e-mail. */
  scanId: string | null;
};

/** Sem os tipos do banco, o vínculo pode vir como lista ou como uma linha só. */
function mensagemDe(vinculo: unknown) {
  const linha = Array.isArray(vinculo) ? vinculo[0] : vinculo;
  const m = linha as
    | { class?: string | null; provider_message_id?: string; scan_id?: string | null }
    | null
    | undefined;
  return {
    classe: m?.class ?? null,
    messageId: m?.provider_message_id ?? null,
    scanId: m?.scan_id ?? null,
  };
}

/** As passagens encontradas; os vouchers, guardados na mesma tabela, ficam de fora. */
export function passagensDe(linhas: LinhaCandidata[]): Achado[] {
  return linhas
    .filter((c) => !ehVoucher(c.draft))
    .map((c) => ({
      id: String(c.id),
      receivedAt: String(c.received_at ?? ""),
      criadoEm: String(c.created_at ?? ""),
      draft: rascunhoGuardado(c.draft),
      ...mensagemDe(c.mail_messages),
    }));
}

export function vouchersDe(linhas: LinhaCandidata[]): VoucherAchado[] {
  return linhas.flatMap((c) => {
    const voucher = voucherGuardado(c.draft);
    if (!voucher) return [];
    return [{ id: String(c.id), messageId: mensagemDe(c.mail_messages).messageId, voucher }];
  });
}

const ehVoucher = (draft: unknown) =>
  typeof draft === "object" && draft !== null && "voucher" in draft;
