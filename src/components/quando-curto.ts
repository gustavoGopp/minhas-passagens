import { utcToLocal } from "@/lib/trips/time";

const DIA_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/**
 * "sex 04/12 às 19:00" no fuso dado, como a linha de viagem (L2 da auditoria de telas).
 * Fora do ano de `agora`, com o ano: "sex 08/01/2027 às 09:00".
 */
export function quandoCurto(iso: string, timeZone: string, agora = new Date().toISOString()) {
  const local = utcToLocal(iso, timeZone);
  const semana = DIA_DA_SEMANA[new Date(`${local.slice(0, 10)}T12:00:00Z`).getUTCDay()];
  const ano =
    local.slice(0, 4) === utcToLocal(agora, timeZone).slice(0, 4) ? "" : `/${local.slice(0, 4)}`;
  return `${semana} ${local.slice(8, 10)}/${local.slice(5, 7)}${ano} às ${local.slice(11, 16)}`;
}
