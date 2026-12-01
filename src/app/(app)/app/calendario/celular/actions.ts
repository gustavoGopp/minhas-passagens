"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/current-user";
import { gerarLink } from "@/lib/calendar/feed";
import { feedUrl, webcalUrl } from "@/lib/calendar/link";
import { getRequestOrigin } from "@/lib/request-origin";
import { exigir } from "@/lib/supabase/exigir";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface EstadoDoLink {
  /** O link em claro: só nesta resposta, logo depois de gerado. */
  link?: string;
  /** O mesmo link em "webcal://", para o iPhone e o Mac. */
  webcal?: string;
}

/** Gera ou troca o link da pessoa logada. O antigo para de funcionar na hora. */
export async function gerarLinkAction(): Promise<EstadoDoLink> {
  const user = await getCurrentUser();
  const token = await gerarLink(user.id, new Date().toISOString());
  revalidatePath("/app/calendario/celular");
  const link = feedUrl(await getRequestOrigin(), token);
  return { link, webcal: webcalUrl(link) };
}

/** Desliga o link: a pessoa apaga a própria linha (regra de acesso de calendar_feeds). */
export async function desligarLinkAction() {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();
  exigir(
    await supabase.from("calendar_feeds").delete().eq("user_id", user.id),
    "Falha ao desligar o calendário no celular",
  );
  revalidatePath("/app/calendario/celular");
}
