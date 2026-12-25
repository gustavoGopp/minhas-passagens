import { bloco, Estado } from "@/components/ui";
import { registrarFalha } from "@/lib/falhas";
import { prazosPorPassagem } from "@/lib/mail/mudancas-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * "Dá para desistir desta sem custo até sexta, 14h07." Só com o e-mail da compra e dentro
 * das 24 horas; fora disso não mostra nada, nem se a leitura falhar.
 */
export async function PrazoParaDesistir({
  userId,
  bookingId,
  now,
}: {
  userId: string;
  bookingId: string;
  now: string;
}) {
  const texto = await textoDaPassagem(userId, bookingId, now).catch(async (e) => {
    await registrarFalha("tela:prazo-para-desistir", e);
    return null;
  });
  if (!texto) return null;
  return (
    <p className={bloco}>
      <Estado tom="pendente">{texto}</Estado>
    </p>
  );
}

async function textoDaPassagem(userId: string, bookingId: string, now: string) {
  const prazos = await prazosPorPassagem(await createSupabaseServerClient(), userId, now);
  return prazos.get(bookingId) ?? null;
}
