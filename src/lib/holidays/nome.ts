import type { HolidayEvent } from "./types";

/**
 * "Dia de São Jorge (Rio de Janeiro)"; sem lugar a dizer, só o nome. Fica fora do index
 * para o formulário do monitor não levar a lista de feriados ao navegador.
 */
export const nomeDoFeriado = (e: Pick<HolidayEvent, "name" | "onde">) =>
  e.onde ? `${e.name} (${e.onde})` : e.name;
