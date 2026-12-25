"use server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { abrirCompra, type CompraAberta } from "@/lib/comprar/abrir";
import { lerVoo } from "@/lib/comprar/link";

/** Confere o preço e acha a página de compra. O voo vem do endereço e é conferido de novo. */
export async function abrirCompraAction(params: Record<string, string>): Promise<CompraAberta> {
  const user = await getCurrentUser();
  const voo = lerVoo(params);
  if (!voo) return { tipo: "falhou" };
  return abrirCompra(user.id, voo);
}
