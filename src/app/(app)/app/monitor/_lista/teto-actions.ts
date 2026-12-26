"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { loadHolidayContext } from "@/lib/holidays/context";
import { carregarComparador, perguntasDoTeto, responderAoTeto } from "@/lib/prices/historico";
import { reaisCurtos } from "@/lib/prices/lista";
import { listMonitors } from "@/lib/prices/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface RespostaNaTela {
  ok: boolean;
  texto: string;
}

const aeroporto = z.string().regex(/^[A-Z]{3}$/);
const respostaSchema = z.object({
  origin: aeroporto,
  destination: aeroporto,
  pergunta: z.enum(["baixar", "subir"]),
  sugerido: z.coerce.number().int().positive(),
  resposta: z.enum(["sim", "nao"]),
});

/**
 * A resposta à pergunta do teto. A pergunta é refeita aqui: se ela não vale mais, ou se o
 * valor não é o que o app sugeriu, nada muda.
 */
export async function responderTetoAction(
  _antes: RespostaNaTela | null,
  fd: FormData,
): Promise<RespostaNaTela> {
  const user = await getCurrentUser();
  const lida = respostaSchema.safeParse(Object.fromEntries(fd));
  if (!lida.success) return { ok: false, texto: "Não entendi a resposta. Nada mudou." };
  const r = lida.data;
  const [client, monitores, ctx] = await Promise.all([
    createSupabaseServerClient(),
    listMonitors(user.id),
    loadHolidayContext(user.id),
  ]);
  const comparador = await carregarComparador(client, user.id, { monitores, ctx });
  const perguntas = comparador
    ? await perguntasDoTeto(client, user.id, { monitores, ctx, comparador })
    : [];
  const p = perguntas.find(
    (x) =>
      x.origin === r.origin &&
      x.destination === r.destination &&
      x.pergunta === r.pergunta &&
      x.sugeridoCents === r.sugerido,
  );
  revalidatePath("/app", "layout");
  if (!p)
    return { ok: false, texto: "Os preços mudaram desde a pergunta. O teto ficou como está." };
  const sim = r.resposta === "sim";
  await responderAoTeto(client, user.id, p, sim, monitores);
  const trecho = `${cidadeCurta(p.origin)} → ${cidadeCurta(p.destination)}`;
  if (sim) return { ok: true, texto: `Teto de ${trecho} agora é ${reaisCurtos(p.sugeridoCents)}.` };
  const quando = p.pergunta === "subir" ? "3 meses" : "1 mês";
  return {
    ok: true,
    texto: `O teto de ${trecho} continua ${reaisCurtos(p.tetoCents)}. Só pergunto de novo daqui a ${quando}.`,
  };
}
