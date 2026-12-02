import type { TripAlert } from "./rules";

/**
 * Notas da lista de Passagens (decisão do dono em 02/12): só o que pede ação, embaixo
 * da linha de viagem. "Compra repetida" (problema) vem antes de "Check-in aberto".
 */
export interface NotaDaLista {
  texto: "Compra repetida" | "Check-in aberto";
  tom: "problema" | "ok";
}

const NOTA: Partial<Record<TripAlert["type"], NotaDaLista>> = {
  duplicate: { texto: "Compra repetida", tom: "problema" },
  checkin: { texto: "Check-in aberto", tom: "ok" },
};

export function notasDaLista(alertas: TripAlert[]): Map<string, NotaDaLista[]> {
  const notas = new Map<string, NotaDaLista[]>();
  for (const a of alertas) {
    const nota = NOTA[a.type];
    if (!nota) continue;
    for (const id of a.flightIds) {
      const lista = notas.get(id) ?? [];
      if (!lista.some((n) => n.texto === nota.texto)) lista.push(nota);
      notas.set(id, lista);
    }
  }
  for (const lista of notas.values())
    lista.sort((x, y) => (x.tom === y.tom ? 0 : x.tom === "problema" ? -1 : 1));
  return notas;
}
