"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { apagarMarcas, gravarMarcas } from "@/lib/semanas/sem-viagem-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const cidade = z.string().trim().min(1).max(80);
const trechosSchema = z
  .array(z.object({ de: cidade, para: cidade, dia: z.iso.date() }))
  .min(1)
  .max(2);
const idsSchema = z.array(z.uuid()).max(50);

function atualizar() {
  // As semanas aparecem no Início e na tela própria; o preço no alvo, no Início e em Avisos.
  for (const tela of ["/app", "/app/semanas", "/app/avisos"]) revalidatePath(tela);
}

/** "Não viajo": marca a ida, a volta ou as duas de uma semana. */
export async function marcarSemViagemAction(formData: FormData) {
  const user = await getCurrentUser();
  const [de, para, dia] = ["de", "para", "dia"].map((c) => formData.getAll(c));
  const trechos = trechosSchema.parse(de.map((d, i) => ({ de: d, para: para[i], dia: dia[i] })));
  const soltar = idsSchema.parse(formData.getAll("soltar"));
  const client = await createSupabaseServerClient();
  await apagarMarcas(client, user.id, soltar);
  await gravarMarcas(client, user.id, trechos);
  atualizar();
}

/** "Desfazer": o trecho volta a ser cobrado. */
export async function desfazerSemViagemAction(formData: FormData) {
  const user = await getCurrentUser();
  const ids = idsSchema.min(1).parse(formData.getAll("id"));
  await apagarMarcas(await createSupabaseServerClient(), user.id, ids);
  atualizar();
}
