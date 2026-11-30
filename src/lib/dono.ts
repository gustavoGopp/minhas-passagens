/**
 * Quem é o dono da instância: quem recebe os alertas do vigia diário. Pedido do
 * dono em 30/11: definido por configuração (DONO_EMAIL na Vercel), porque ele passou
 * a usar uma conta nova e a regra antiga, "a conta mais antiga", mandava os alertas
 * para a conta que ele não usa. Sem a variável, vale a regra antiga.
 *
 * Valor que não é e-mail é recusado: nunca vira "a conta mais antiga" em silêncio.
 */
import { z } from "zod";

export type DonoConfigurado =
  { tipo: "nenhum" } | { tipo: "email"; email: string } | { tipo: "invalido" };

const emailSchema = z.email();

export function donoConfigurado(valor: string | undefined): DonoConfigurado {
  const v = (valor ?? "").trim().toLowerCase();
  if (!v) return { tipo: "nenhum" };
  return emailSchema.safeParse(v).success ? { tipo: "email", email: v } : { tipo: "invalido" };
}

/** Escapa os curingas do `ilike` (% e _) para a comparação ser exata. */
export function semCuringas(email: string): string {
  return email.replace(/[\\%_]/g, "\\$&");
}
