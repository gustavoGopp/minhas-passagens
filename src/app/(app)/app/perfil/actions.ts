"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/current-user";
import { profileUpdateSchema, updateProfile } from "@/lib/profiles/repo";

export interface ProfileFormState {
  ok?: boolean;
  error?: string;
}

/** Erro em palavras, pelo campo recusado (o esquema fala a língua do banco). */
const ERRO_DO_CAMPO: Record<string, string> = {
  timezone: "Fuso horário desconhecido. Use o formato America/Sao_Paulo.",
  quiet_hours_start: "Escreva o começo do silêncio como 22:00.",
  quiet_hours_end: "Escreva o fim do silêncio como 07:00.",
  home_city: "Escolha a cidade onde você mora na lista.",
  uf: "Escolha o estado na lista.",
  holiday_city: "Escolha a cidade dos feriados na lista.",
  display_name: "O nome pode ter até 80 letras.",
};

export async function saveProfileAction(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const user = await getCurrentUser();
  const parsed = profileUpdateSchema.safeParse({
    display_name: formData.get("display_name") ?? "",
    timezone: formData.get("timezone"),
    uf: formData.get("uf") ?? "",
    quiet_hours_start: formData.get("quiet_hours_start"),
    quiet_hours_end: formData.get("quiet_hours_end"),
    holiday_city: formData.get("holiday_city") ?? "",
    home_city: formData.get("home_city") ?? "",
    show_optional_holidays: formData.get("show_optional_holidays") === "on",
    show_christian_holidays: formData.get("show_christian_holidays") === "on",
    show_jewish_holidays: formData.get("show_jewish_holidays") === "on",
    jewish_israel: formData.get("jewish_israel") === "on",
  });
  if (!parsed.success) {
    const campo = String(parsed.error.issues[0]?.path[0] ?? "");
    return { error: ERRO_DO_CAMPO[campo] ?? "Confira os campos e tente de novo." };
  }
  await updateProfile(user.id, parsed.data);
  revalidatePath("/app/perfil");
  revalidatePath("/app/calendario");
  return { ok: true };
}
