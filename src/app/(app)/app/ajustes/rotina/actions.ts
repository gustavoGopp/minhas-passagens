"use server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { utcToLocal } from "@/lib/trips/time";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { getProfile } from "@/lib/profiles/repo";
import { salvarRotina } from "@/lib/rotina/repo";
import { lerRotina } from "@/lib/rotina/tela";
import { atualizarTelas } from "@/lib/telas/atualizar";

export interface EstadoDaRotina {
  error?: string;
}

/** Salva a rotina: a ida, a volta e o teto valem para todas as semanas pela frente. */
export async function salvarRotinaAction(
  _antes: EstadoDaRotina,
  fd: FormData,
): Promise<EstadoDaRotina> {
  const user = await getCurrentUser();
  let bruto: unknown;
  try {
    bruto = JSON.parse(String(fd.get("rotina") ?? ""));
  } catch {
    return { error: "Dados inválidos." };
  }
  const perfil = await getProfile(user.id);
  if (!perfil?.home_city) return { error: "Diga antes a cidade onde você mora, em Ajustes." };
  const lida = lerRotina(bruto, perfil.home_city);
  if ("error" in lida) return lida;
  const timeZone = perfil.timezone || DEFAULT_TZ;
  await salvarRotina(user.id, {
    rotina: lida.rotina,
    homeCity: perfil.home_city,
    timeZone,
    today: utcToLocal(new Date().toISOString(), timeZone).slice(0, 10),
  });
  atualizarTelas();
  redirect("/app/ajustes?salvo=1");
}
