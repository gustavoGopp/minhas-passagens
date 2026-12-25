"use server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { getDecryptedKey } from "@/lib/integrations/repo";
import { buscarProximosVoos } from "@/lib/protecao/buscar-voos";
import { linhasDosVoos, type LinhaDeVoo } from "@/lib/protecao/tela";
import { isBus } from "@/lib/trips/airlines";
import { getTrip } from "@/lib/trips/repo";

export type EstadoDosVoos = { linhas?: LinhaDeVoo[]; erro?: string; semChave?: boolean };

const pedidoSchema = z.object({ passagem: z.uuid(), voo: z.uuid() });

/** Só busca quando a pessoa toca no botão: cada dia consultado gasta uma busca do mês. */
export async function proximosVoosAction(_: EstadoDosVoos, fd: FormData): Promise<EstadoDosVoos> {
  const user = await getCurrentUser();
  const pedido = pedidoSchema.safeParse({ passagem: fd.get("passagem"), voo: fd.get("voo") });
  if (!pedido.success) return { erro: "Não achei esse voo. Abra a passagem de novo." };
  try {
    const viagem = await getTrip(user.id, pedido.data.passagem);
    const voo = viagem?.flights.find((f) => f.id === pedido.data.voo);
    if (!voo || isBus(voo.airline)) return { erro: "Não achei esse voo. Abra a passagem de novo." };
    const chave = await getDecryptedKey(user.id, "serpapi");
    if (!chave) return { semChave: true, erro: "Falta a chave da SerpApi, que consulta os voos." };
    const now = new Date().toISOString();
    const r = await buscarProximosVoos(chave, voo, now);
    return r.ok ? { linhas: linhasDosVoos(r.voos, voo.origin, now) } : { erro: r.erro };
  } catch (e) {
    await registrarFalha("tela:proximos-voos", e);
    return { erro: "Não consegui consultar os voos agora. Veja no site da companhia." };
  }
}
