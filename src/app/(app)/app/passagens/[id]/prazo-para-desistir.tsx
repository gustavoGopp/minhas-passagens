import { bloco, Estado } from "@/components/ui";
import { registrarFalha } from "@/lib/falhas";
import { comprasNoPrazo } from "@/lib/mail/mudancas-repo";
import { prazoParaDesistir, textoDoPrazo } from "@/lib/protecao/desistencia";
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
  const compras = await comprasNoPrazo(await createSupabaseServerClient(), userId, now);
  const compra = compras.find((c) => c.bookingId === bookingId);
  const prazo = compra && prazoParaDesistir(compra, now);
  return prazo ? textoDoPrazo(prazo, compra.draft) : null;
}
