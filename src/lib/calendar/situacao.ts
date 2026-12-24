/** Situação do link do calendário no celular, em palavras e no fuso da pessoa. Lógica pura. */
import { diaEHora } from "@/lib/prices/detalhe";
import { utcToLocal } from "@/lib/trips/time";

export function situacaoDoLink(
  feed: { created_at: string; last_fetched_at: string | null },
  timeZone: string,
): { desde: string; leitura: string } {
  const criado = utcToLocal(feed.created_at, timeZone);
  const desde = `Ligado desde ${diaEHora(criado.slice(0, 10))}.`;
  if (!feed.last_fetched_at) {
    return {
      desde,
      leitura:
        "O calendário ainda não leu o link. Depois de adicionar, o Google Agenda pode levar até um dia.",
    };
  }
  const lido = utcToLocal(feed.last_fetched_at, timeZone);
  return {
    desde,
    leitura: `Última leitura pelo calendário: ${diaEHora(lido.slice(0, 10), lido.slice(11, 16))}.`,
  };
}
